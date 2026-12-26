// The gate's rules on C++ code a change adds: its suppressions (NOLINT and #pragma diagnostic ignored) and the existing rules that read
// C++ as they read the other languages. Which of those fail a change and which advise is for C++'s own calibration to say, so these
// tests take a finding from either list, and hold only a suppression to being a violation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cppRepo, everyFinding, gateOn, ofRule, times } from './cpp-harness.mjs';

// ------------------------------------------------------------------------------------------------- suppressions

const REASON = 'the wire format needs it';
const NINE = 'wire need';
const EIGHT = 'wire fmt';

test('the reasons used here are 9 and 8 characters long', () => assert.deepEqual([NINE.length, EIGHT.length], [9, 8]));

// The added lines, and whether the suppression in them fails.
const NOLINT_FORMS = ['NOLINT', 'NOLINTNEXTLINE', 'NOLINTBEGIN'];
const NOLINT_ROWS = NOLINT_FORMS.flatMap((form) => [
  [`// ${form}`, true],
  [`// ${form}(google-runtime-int)`, true],
  [`// ${form}: ${REASON}`, true],
  [`// ${form}(): ${REASON}`, true],
  [`// ${form}(google-runtime-int): ${EIGHT}`, true],
  [`// ${form}(google-runtime-int): ${NINE}`, false],
  [`// ${form}(google-runtime-int, cert-err34-c): ${REASON}`, false],
  [`/* ${form}(google-runtime-int): ${REASON} */`, false],
]);
const PRAGMA_ROWS = ['GCC', 'clang'].flatMap((tool) => [
  [`#pragma ${tool} diagnostic ignored "-Wshadow"`, true],
  [`#pragma ${tool} diagnostic ignored "-Wshadow" // ${EIGHT}`, true],
  [`#pragma ${tool} diagnostic ignored "-Wshadow" // ${NINE}`, false],
  [`#pragma ${tool} diagnostic ignored // ${REASON}`, true],
  [`#pragma ${tool} diagnostic push`, false],
  [`#pragma ${tool} diagnostic pop`, false],
]);
const OTHER_ROWS = [
  ['#pragma once', false],
  ['const char* kHelp = "write NOLINT or #pragma GCC diagnostic ignored";', false],
  [`// NOLINTEND(google-runtime-int)`, false],
];

test('an added C++ suppression fails unless it names the check or warning and gives a reason of 9 or more characters', async (t) => {
  for (const [line, fails] of [...NOLINT_ROWS, ...PRAGMA_ROWS, ...OTHER_ROWS]) {
    const report = await gateOn(t, { 'src/a.cpp': `int first = 1;\n${line}\nint second = 2;\n` });
    assert.equal(report.scored.files, 1, line);
    assert.deepEqual(report.violations.filter((v) => v.rule === 'suppression').map((v) => [v.file, v.line]), fails ? [['src/a.cpp', 2]] : [], line);
  }
});

test('a suppression at the end of a line of C++ is read too, and one the change did not add is not reported', async (t) => {
  const r = cppRepo(t, { 'src/a.cpp': 'long first = 1; // NOLINT\n#pragma GCC diagnostic ignored "-Wshadow"\n' });
  r.write({ 'src/a.cpp': 'long first = 1; // NOLINT\n#pragma GCC diagnostic ignored "-Wshadow"\nlong second = 2; // NOLINT\n' });
  assert.deepEqual((await r.gate()).violations.filter((v) => v.rule === 'suppression').map((v) => v.line), [3]);
});

// ------------------------------------------------------------------------------------------------- the rules that read C++

const fn = (body, name = 'Run') => `int ${name}(int a, int b, int c) {\n${body}\n}\n`;
const trying = (handler, caught = '...') => fn(`  try {\n    Work(a);\n  } catch (${caught}) {\n${handler}\n  }\n  return b;`);
const inClass = (keyword, members) => `${keyword} Cache {\n${members.join('\n')}\n};\n`;
const SAME = '  int total = a + b;\n  Store(total);\n  return total * c;';

// Each rule: code it reports, and code close to it that it does not.
const RULES = [
  ['commented-out-code', [
    ['a commented-out block', '// int total = 0;\n// total = Add(total, 1);\n// Store(total);\nint x = 1;\n'],
  ], [
    ['prose', '// The total starts at zero,\n// and grows by one for each row.\nint x = 1;\n'],
  ]],
  ['unreachable-code', [
    ['after a return', fn('  return a;\n  Store(b);')],
    ['after a throw', fn('  throw Failed();\n  Store(b);')],
    ['after a break', fn('  while (a) {\n    break;\n    Store(b);\n  }\n  return c;')],
  ], [
    ['after an if that returns', fn('  if (a) return a;\n  Store(b);\n  return c;')],
    ['the next case', fn('  switch (a) {\n    case 1: return b;\n    case 2: return c;\n  }\n  return a;')],
    ['a label a goto reaches', fn('  if (a) goto done;\n  return b;\ndone:\n  return c;')],
  ]],
  ['identical-branches', [
    ['if and else', fn('  if (a) {\n    Store(b);\n    Store(c);\n  } else {\n    Store(b);\n    Store(c);\n  }\n  return a;')],
    ['two cases', fn('  switch (a) {\n    case 1:\n      Store(b);\n      Store(c);\n      break;\n    case 2:\n      Store(b);\n      Store(c);\n      break;\n    default:\n      Store(a);\n  }\n  return a;')],
    ['the same condition twice', fn('  if (a > b) {\n    Store(b);\n  } else if (a > b) {\n    Store(c);\n  }\n  return a;')],
  ], [
    ['branches that differ', fn('  if (a) {\n    Store(b);\n    Store(c);\n  } else {\n    Store(c);\n    Store(b);\n  }\n  return a;')],
  ]],
  ['identical-functions', [
    ['two functions with one body', `${fn(SAME, 'First')}${fn(SAME, 'Second')}`],
  ], [
    ['bodies that differ', `${fn(SAME, 'First')}${fn(SAME.replace('a + b', 'a - b'), 'Second')}`],
    ['overloads of one name', `${fn(SAME, 'First')}${fn(SAME, 'First').replace('int c', 'long c')}`],
  ]],
  ['broad-catch', [
    ['one that returns', trying('    return -1;')],
    ['one that assigns a default', trying('    b = 0;')],
    ['one that only cleans up', trying('    Reset();')],
  ], [
    ['one that rethrows', trying('    throw;')],
    ['one that cleans up and rethrows', trying('    Reset();\n    throw;')],
    ['one that logs through a stream macro', trying('    LOG(ERROR) << "work failed";\n    return -1;')],
    ['one that logs through a logger', trying('    logger->error("work failed");\n    return -1;')],
    ['one that logs through a logging library', trying('    spdlog::error("work failed");\n    return -1;')],
    ['one that names what it catches', trying('    return -1;', 'const Timeout& e')],
  ]],
  ['empty-catch', [
    ['a catch of everything', trying('')],
    ['a catch of one type', trying('', 'const Timeout& e')],
  ], [
    ['one that says why', trying('    // A timeout here only delays the next poll.')],
    ['one that handles it', trying('    return -1;')],
  ]],
  ['condition-complexity', [
    ['four operators', fn('  return a > 1 && b > 2 && c > 3 && a < 9 && b < 9;')],
  ], [
    ['three operators', fn('  return a > 1 && b > 2 && c > 3 && a < 9;')],
  ]],
  ['nested-ternary', [
    ['one in the middle of another', fn('  return a ? (b ? 1 : 2) : 3;')],
  ], [
    ['a chain', fn('  return a ? 1 : b ? 2 : 3;')],
  ]],
  ['class-methods', [
    ['21 declared methods', inClass('class', times(21, (i) => `  void Step${i}();`))],
    ['21 methods with bodies', inClass('class', times(21, (i) => `  int Step${i}() { return ${i}; }`))],
    ['21 methods of a struct', inClass('struct', times(21, (i) => `  void Step${i}();`))],
  ], [
    ['20 methods and as many fields', inClass('class', times(20, (i) => `  void Step${i}();\n  int field${i}_;`))],
  ]],
  ['class-lines', [
    ['401 lines', inClass('class', times(399, (i) => `  int field${i}_;`))],
  ], [
    ['400 lines', inClass('class', times(398, (i) => `  int field${i}_;`))],
  ]],
];

test('each of these rules reports C++ code that breaks it and leaves alone C++ code that does not', async (t) => {
  for (const [rule, broken, fine] of RULES) {
    for (const [name, code] of broken) {
      const found = ofRule(await gateOn(t, { 'src/a.cpp': code }), rule);
      assert.deepEqual(found.map((f) => f.file), ['src/a.cpp'], `${rule}: ${name}`);
    }
    for (const [name, code] of fine) {
      const report = await gateOn(t, { 'src/a.cpp': code });
      assert.equal(report.scored.files, 1, `${rule}: ${name}`);
      assert.deepEqual(ofRule(report, rule), [], `${rule}: ${name}`);
    }
  }
});

test('none of these rules reports C++ code the change did not add', async (t) => {
  const old = Object.fromEntries(RULES.flatMap(([rule, broken]) => broken.map(([, code], i) => [`src/${rule}-${i}.cpp`, code])));
  const r = cppRepo(t, old);
  r.write(Object.fromEntries(Object.entries(old).map(([file, code]) => [file, `${code}\nint added = 1;\n`])));
  const report = await r.gate();
  assert.equal(report.scored.files, Object.keys(old).length);
  const rules = new Set(RULES.map(([rule]) => rule));
  assert.deepEqual(everyFinding(report).filter((f) => rules.has(f.rule)), []);
});

test('no-test-change counts C++: more than 300 added lines of product code with no test file touched', async (t) => {
  const product = (lines) => `int First(int a) { return a; }\n${times(lines - 1, (i) => `int row${i} = ${i};`).join('\n')}\n`;
  const rows = [
    ['301 lines and no test', { 'src/a.cpp': product(301) }, 1],
    ['300 lines and no test', { 'src/a.cpp': product(300) }, 0],
    ['301 lines and a C++ test', { 'src/a.cpp': product(301), 'src/a_unittest.cpp': 'int Check() { return 1; }\n' }, 0],
  ];
  for (const [name, files, count] of rows) {
    const found = ofRule(await gateOn(t, files), 'no-test-change');
    assert.deepEqual(found.map((f) => [f.value, f.limit]), count ? [[301, 300]] : [], name);
  }
});

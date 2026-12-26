// How the gate's rules read what is C++'s own: where a suppression may sit and what counts as naming a check, handlers that log or pass
// an exception on, jumps and labels, members of a class, and comments that show code. And which of these rules fail a change in C++.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LIMITS } from '../scripts/lib/quality/limits.mjs';
import { repoQuality } from '../scripts/lib/quality/repo.mjs';
import { snapshotTree } from '../scripts/lib/git-tree.mjs';
import { CLOCK, cppRepo, everyFinding, gateOn, ofRule, times } from './cpp-harness.mjs';

const REASON = 'the wire format needs it';
const suppressed = (report) => report.violations.filter((v) => v.rule === 'suppression').map((v) => v.line);
const fn = (body, name = 'Run') => `int ${name}(int a, int b, int c) {\n${body}\n}\n`;

// Holds every [name, code, how many findings] row to one rule, each in a file of its own.
async function holds(t, rule, rows, file = 'src/a.cpp') {
  for (const [name, code, count] of rows) {
    const report = await gateOn(t, { [file]: code });
    assert.equal(report.scored.files, 1, name);
    assert.equal(ofRule(report, rule).length, count, `${name}: ${JSON.stringify(everyFinding(report))}`);
  }
}

test('a C++ suppression is found wherever its tool reads it, on the line it is written on', async (t) => {
  const rows = [
    ['after the reason', `int a; // ${REASON} NOLINT(google-runtime-int)`, []],
    ['after a comment that names nothing', `int a; // ${REASON} NOLINT`, [1]],
    ['behind a macro', '#define WIDTH(a) (a) // NOLINT', [1]],
    ['in a block comment behind a macro', '#define WIDTH 1 /* NOLINT */', [1]],
    ['behind an include', '#include "a.h"  // NOLINT(build/include)', [1]],
    ['opening a line of a block comment, before a call', '/*\nNOLINTNEXTLINE because of foo(x) */\nint a;', [2]],
    ['after a continued line comment', '// hi \\\nNOLINT see foo(x)\nint a;', [2]],
    ['where a class macro would stand', '// class NOLINT Foo {\nint a;', [1]],
    ['in a class macro\'s arguments', '// class API(NOLINT) Foo {\nint a;', [1]],
    ['twice in one block comment', '/* NOLINT\n\n NOLINT */\nint a;', [1, 3]],
    ['inside a block comment', '/* The next line is wide.\n NOLINTNEXTLINE */\nint a;', [2]],
    ['a pragma amid parameters', 'void f(int a,\n#pragma GCC diagnostic ignored "-Wshadow"\nint b);', [2]],
    ['in a macro\'s string', '#define HELP "// NOLINT"', []],
    ['a digit separator before a string', '#define N f(1\'000, "// NOLINT")', []],
    ['another word', '// NOLINTER is a tool', []],
  ];
  for (const [name, code, lines] of rows) assert.deepEqual(suppressed(await gateOn(t, { 'src/a.cpp': `${code}\n` })), lines, name);
});

test('a name that covers every check names none, and a reason above a pragma counts', async (t) => {
  const rows = [
    [`// NOLINT(*): ${REASON}`, 1],
    [`// NOLINT(google-*): ${REASON}`, 1],
    [`// NOLINT(google-runtime-int,): ${REASON}`, 1],
    ['// NOLINT(google-runtime-int): ----------', 1],
    [`// NOLINT(clang-diagnostic-c++98-compat): ${REASON}`, 0],
    [`#pragma GCC diagnostic ignored "-Wall" // ${REASON}`, 1],
    [`#pragma clang diagnostic ignored "-Weverything" // ${REASON}`, 1],
    [`// ${REASON}\n#pragma GCC diagnostic ignored "-Wshadow"`, 0],
    [`// ${REASON}\n\n#pragma GCC diagnostic ignored "-Wshadow"`, 1],
    [`#  pragma GCC diagnostic \\\n  ignored "-Wshadow" /* ${REASON} */`, 0],
  ];
  for (const [code, count] of rows) assert.equal(suppressed(await gateOn(t, { 'src/a.cpp': `${code}\n` })).length, count, code);
});

test('a reasoned C++ suppression still fails in a benchmark, the repo report lists a bare one, and a file too large to parse is read by line', async (t) => {
  const r = cppRepo(t);
  r.write({ 'src/a.cpp': `int a; // NOLINT(google-runtime-int): ${REASON}\nint b; // NOLINT\n` });
  assert.deepEqual(suppressed(await r.gate()), [2]);
  assert.deepEqual(suppressed(await r.gate({ mode: 'benchmark' })), [1, 2]);
  const whole = await repoQuality(r.dir, { rev: snapshotTree(r.dir), limits: DEFAULT_LIMITS, now: CLOCK });
  assert.deepEqual(suppressed(whole), [2]);
  const large = `${'int filler_name_for_a_long_line = 0;\n'.repeat(15000)}int b; // NOLINT\n#pragma GCC diagnostic ignored "-Wshadow"\n`;
  assert.deepEqual(suppressed(await gateOn(t, { 'src/a.cpp': large })), [15001, 15002]);
});

test('NOLINT is C++\'s own: the word in a comment of another language is not a suppression', async (t) => {
  assert.deepEqual(suppressed(await gateOn(t, { 'src/a.js': 'export const a = 1; // NOLINT\n' })), []);
});

const handler = (body) => fn(`  try {\n    Work(a);\n  } catch (...) {\n    ${body}\n  }\n  return b;`);
const HANDLERS = [
  ['a name that only holds the letters log', handler('catalog.clear();\n    return dialog(a);'), 1],
  ['a throw in a lambda that is only defined', handler('later = [] { throw Failed(); };'), 1],
  ['the exception kept for another thread', handler('promise.set_exception(std::current_exception());'), 0],
  ['a nested throw', handler('std::throw_with_nested(Failed());'), 0],
  ['std::cerr', handler('std::cerr << "work failed";'), 0],
  ['fprintf to stderr', handler('fprintf(stderr, "work failed");'), 0],
  ['a log function named in camel case', handler('LogError("work failed");'), 0],
  ['a macro with a prefix', handler('ABSL_LOG(ERROR) << "work failed";'), 0],
];

test('broad-catch reads what a C++ handler does with the exception, in product code', async (t) => {
  await holds(t, 'broad-catch', HANDLERS);
  await holds(t, 'broad-catch', HANDLERS.map(([name, code]) => [name, code, 0]), 'src/a_test.cpp');
});

test('the other rules on a catch do not read C++', async (t) => {
  await holds(t, 'log-only-catch', [['only logs', handler('log.error("work failed");'), 0]]);
  await holds(t, 'rethrow-catch', [['only rethrows', handler('throw;'), 0]]);
});

test('unreachable-code follows goto, labels, coroutines and the preprocessor', async (t) => {
  await holds(t, 'unreachable-code', [
    ['after a goto', fn('  goto done;\n  Store(b);\ndone:\n  return c;'), 1],
    ['after a co_return', fn('  co_return a;\n  Store(b);'), 1],
    ['in a case', fn('  switch (a) {\n    case 1:\n      return b;\n      Store(b);\n  }\n  return c;'), 1],
    ['several statements after a label', fn('  if (a) goto done;\n  return b;\ndone:\n  Store(b);\n  return c;'), 0],
    ['a label in a block', fn('  goto done;\n  {\n    done:\n    Store(b);\n  }\n  return c;'), 0],
    ['a co_return that makes a coroutine', fn('  throw Failed();\n  co_return;'), 0],
    ['code the preprocessor chooses', fn('  return a;\n#ifdef WIDE\n  Store(b);\n#endif'), 0],
    ['a condition behind a macro the parser cannot follow', 'struct Row {\n  CONSTEXPR Row() {\n    if CONSTEXPR20 (kind<R, C>::value != kinds::set)\n      return;\n    Store(1);\n  }\n};\n', 0],
  ]);
});

const BODY = '    int total = a + b;\n    Store(total);\n    return total;';
const method = (name, end = '') => `  int ${name}(int a, int b) ${end}{\n${BODY}\n  }`;

test('identical-functions compares C++ methods and names the later one, and leaves out those that share a name', async (t) => {
  const report = await gateOn(t, { 'src/a.cpp': `class Cache {\n${method('First')}\n${method('Second')}\n};\n` });
  assert.deepEqual(report.violations.map((v) => [v.rule, v.line, v.name]), [['identical-functions', 7, 'Cache::Second']]);
  await holds(t, 'identical-functions', [
    ['const and not', `class Cache {\n${method('At')}\n${method('At', 'const ')}\n};\n`, 0],
    ['one name in two classes', `class Cache {\n${method('At')}\n};\nclass Table {\n${method('At')}\n};\n`, 0],
  ]);
});

test('identical-branches leaves out arms that #ifdef keeps apart', async (t) => {
  const twin = (label) => `    case ${label}:\n      Store(b);\n      Store(c);\n      break;\n`;
  const body = (between) => fn(`  switch (a) {\n${twin(1)}${between}${twin(2)}${between && '#endif\n'}    default:\n      Store(a);\n  }\n  return a;`);
  await holds(t, 'identical-branches', [['nothing between', body(''), 1], ['an #ifdef between', body('#ifdef WIDE\n'), 0]]);
});

test('class-methods counts what a C++ class declares as its own methods, and is advice as class-lines is', async (t) => {
  const steps = (n) => times(n, (i) => `  void Step${i}();`).join('\n');
  const holding = (members, n = 20) => `class Cache {\n${steps(n)}\n${members}\n};\n`;
  await holds(t, 'class-methods', [
    ['a constructor', holding('  Cache();'), 1],
    ['a conversion operator', holding('  operator bool() const;'), 1],
    ['a method that returns a pointer', holding('  int* Row(int);'), 1],
    ['a template method', holding('  template <class T> void Add(T t);'), 1],
    ['a method behind #if', holding('#if WIDE\n  void Wide();\n#endif'), 1],
    ['a pointer to a function', holding('  int (*callback)(int);'), 0],
    ['a friend', holding('  friend void Swap(Cache& a, Cache& b);'), 0],
    ['defaulted and deleted ones', holding('  ~Cache() = default;\n  Cache(const Cache&) = delete;'), 0],
    ['a nested class with methods of its own', holding('  struct Row {\n    void Read();\n  };'), 0],
    ['a class declared and never written', 'class Cache;\n', 0],
  ]);
  const report = await gateOn(t, { 'src/a.cpp': `class Cache {\n${steps(21)}\n${times(400, (i) => `  int row${i}_;`).join('\n')}\n};\n` });
  assert.deepEqual([report.ok, report.warnings.map((w) => [w.rule, w.name]).filter(([rule]) => rule.startsWith('class-'))], [true, [['class-methods', 'Cache'], ['class-lines', 'Cache']]]);
});

test('commented-out-code tells C++ left out from prose and from code a comment shows', async (t) => {
  await holds(t, 'commented-out-code', [
    ['one statement', '// Store(total);\nint x = 1;\n', 1],
    ['a declared variable', '// std::string name;\nint x = 1;\n', 1],
    ['a loop', '// for (auto& row : rows) {\n//   Store(row);\n// }\nint x = 1;\n', 1],
    ['includes', '// #include "a.h"\n// #include "b.h"\nint x = 1;\n', 1],
    ['prose that ends in a semicolon', '// see below;\nint x = 1;\n', 0],
    ['a heading over an example', '// Usage:\n// Cache cache;\n// cache.Insert(1);\nint x = 1;\n', 0],
    ['Doxygen', '//! Store(total);\nint x = 1;\n/*! Store(total); */\nint y = 1;\n', 0],
    ['a directive', '// NOLINTNEXTLINE(google-runtime-int): the wire format\n// Store(total);\nint x = 1;\n', 0],
  ]);
});

test('unreachable-code, identical-functions and commented-out-code fail a C++ change, and the rest advise', async (t) => {
  const code = `// Store(total);\n${fn('  return a;\n  Store(b);')}${handler('Reset();')}`;
  const report = await gateOn(t, { 'src/a.cpp': code });
  assert.deepEqual([report.violations.map((v) => v.rule).sort(), report.warnings.map((v) => v.rule)], [['commented-out-code', 'unreachable-code'], ['broad-catch']]);
});

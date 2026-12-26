// What the review of the C++ gate found: the cost of blanking macros, a NOSONAR the gate did not see, and _Pragma, the operator form of
// #pragma diagnostic ignored. The other suppressions are in tests/quality-cpp-rules.test.mjs and tests/quality-cpp-rules-reading.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withoutMacros } from '../scripts/lib/quality/cpp-macros.mjs';
import { suppressionsIn } from '../scripts/lib/quality/cpp-suppressions.mjs';
import { cppRepo, gateOn } from './cpp-harness.mjs';

const suppressed = (report) => report.violations.filter((v) => v.rule === 'suppression').map((v) => v.line);

// ------------------------------------------------------------------------------------------------- blanking macros

const blanks = (n) => ' '.repeat(n);

test('a file just under the size cap, made to backtrack, has its macros blanked in under two seconds of processor time', () => {
  const rows = [
    ['spaces, then stars', `AA${blanks(200)}${'*'.repeat(400)}\n`],
    ['tabs, then stars', `AA${'\t'.repeat(200)}${'*'.repeat(400)}\n`],
    ['spaces, a word, then stars', `AA${blanks(199)}x${'*'.repeat(400)}\n`],
  ];
  for (const [name, line] of rows) {
    const text = line.repeat(Math.floor((512 * 1024 - 1) / line.length));
    // Processor time, not the clock: a busy machine does not change it. The first shape took 20 s of it before.
    const before = process.cpuUsage();
    const result = withoutMacros(text);
    const { user, system } = process.cpuUsage(before);
    assert.ok(result === text, `${name}: no macro here, so nothing is blanked`);
    assert.ok(user + system < 2_000_000, `${name}: ${Math.round((user + system) / 1000)} ms`);
  }
});

// The patterns as they were before their cost was fixed, which say what is a macro. A gap they reach across is compared as blanks, since
// only which macros are blanked has to stay.
const CLASS_MACRO = /\b(class|struct|union)(\s+)((?:[A-Z][A-Z0-9_]*(?:\([^()]{0,200}\))?\s+)+)(?=(?!final\b)[A-Za-z_][\w:]*\s*(?:<[^;{}()]{0,200}>\s*)?(?:final\s*)?[:{])/g;
const FUNCTION_MACRO = /^([ \t]*)([A-Z][A-Z0-9_]+[ \t]+)(?=[^\n;=(){}"]{0,200}[ \t*&][^\s;=(){}"]{1,200}\()/gm;
const LINE_MACRO = /^[A-Z][A-Z0-9]*_[A-Z0-9_]+[ \t]*\r?$/gm;
const blank = (text) => text.replace(/[^\r\n]/g, ' ');
const asBefore = (text) => text.replace(LINE_MACRO, blank).replace(CLASS_MACRO, (_, keyword, space, macros) => `${keyword}${space}${blank(macros)}`).replace(FUNCTION_MACRO, (_, indent, macro) => `${indent}${blank(macro)}`);
const untabbed = (text) => text.replaceAll('\t', ' ');

test('which macros are blanked does not change', () => {
  const rows = [
    ['one blank before the name is no macro', 'AA Open(int a);', false],
    ['two blanks before it are', 'AA  Open(int a);', true],
    ['a type and a name', 'AA int Open(int a);', true],
    ['a pointer', 'AA *Open(int a);', true],
    ['an indented one', '  AA int Open(int a);', true],
    ['a gap of 201 blanks before the name', `AA${blanks(201)}Open(int a);`, true],
    ['200 characters of type', `AA ${'t'.repeat(200)} Open(int a);`, true],
    ['201 characters of type', `AA ${'t'.repeat(201)} Open(int a);`, false],
    ['a name of 200 characters', `AA int ${'n'.repeat(200)}(int a);`, true],
    ['a name of 201 characters', `AA int ${'n'.repeat(201)}(int a);`, false],
    ['an assignment', 'AA x = Open(1);', false],
  ];
  for (const [name, code, blanked] of rows) assert.equal(withoutMacros(code), blanked ? code.replace('AA', '  ') : code, name);

  const heads = ['A', 'AA', '\tAA', 'AA BB', 'AA_(1)', 'class AA', 'AA_B\nAA'];
  const gaps = [...[1, 2, 3, 199, 200, 201, 202, 401, 402].map(blanks), '\t', '\t\t', ' \t '];
  const types = ['', '*', 'int ', 'int\t', 'int *', 'a = ', '"s" ', ...[198, 199, 200, 201].map((n) => `${'t'.repeat(n)} `)];
  const names = ['f(', '*f(', '&f(', 'f (', 'f {', 'f;', 'f', ...[200, 201].map((n) => `${'n'.repeat(n)}(`)];
  const differ = heads.flatMap((h) => gaps.flatMap((g) => types.flatMap((y) => names.map((n) => `${h}${g}${y}${n}\nint x;\n`))))
    .filter((code) => untabbed(withoutMacros(code)) !== untabbed(asBefore(code)));
  assert.deepEqual(differ.slice(0, 3), []);
});

// ------------------------------------------------------------------------------------------------- NOSONAR

test('an added NOSONAR in a C++ comment is reported once, on its own line, wherever it stands', async (t) => {
  const rows = [
    ['alone', 'int a; // NOSONAR', [1]],
    ['after other words', 'int a; // the parser needs this NOSONAR', [1]],
    ['in a block comment', 'int a; /* NOSONAR */', [1]],
    ['inside a block comment', '/* The next line is wide.\n NOSONAR */\nint a;', [2]],
    ['opening a line of a block comment', '/*\nNOSONAR see */\nint a;', [2]],
    ['opening a line of a block comment, before a call', '/*\nNOSONAR because of foo(x) */\nint a;', [2]],
    ['after a continued line comment, before a call', '// hi \\\nNOSONAR see foo(x)\nint a;', [2]],
    ['where a class macro would stand', '// class NOSONAR Foo {\nint a;', [1]],
    ['in a class macro\'s arguments', '// class API(NOSONAR) Foo {\nint a;', [1]],
    ['behind a macro', '#define WIDTH 1 // NOSONAR', [1]],
    ['in a string', 'const char* kHelp = "// NOSONAR";', []],
  ];
  for (const [name, code, lines] of rows) {
    const r = cppRepo(t);
    r.write({ 'src/a.cpp': `${code}\n` });
    assert.deepEqual(suppressed(await r.gate()), lines, name);
    assert.deepEqual(suppressed(await r.gate({ mode: 'benchmark' })), lines, `${name}, in a benchmark`);
  }
});

test('a NOSONAR the change did not add is not reported', async (t) => {
  const old = '/*\nNOSONAR because of foo(x) */\nint a;\n';
  assert.deepEqual(suppressed(await gateOn(t, { 'src/a.cpp': `${old}int b; // see NOSONAR\n` }, { 'src/a.cpp': old })), [4]);
});

// ------------------------------------------------------------------------------------------------- _Pragma

const REASON = 'the wire format needs it';
const NINE = 'wire need';
const EIGHT = 'wire fmt';
const ignoring = (tool, warning = ' \\"-Wshadow\\"') => `_Pragma("${tool} diagnostic ignored${warning}")`;

test('an added _Pragma that ignores a diagnostic fails unless it names the warning and has a reason of 9 or more characters', async (t) => {
  assert.deepEqual([NINE.length, EIGHT.length], [9, 8]);
  for (const tool of ['GCC', 'clang']) {
    const pragma = ignoring(tool);
    // [the code, the lines that fail]
    const rows = ['', '#define QUIET ', '#define QUIET(x) x '].flatMap((before) => [
      [`${before}${pragma}`, [1]],
      [`${before}${pragma} // ${EIGHT}`, [1]],
      [`${before}${pragma} // ${NINE}`, []],
      [`${before}${pragma} /* ${REASON} */`, []],
      [`// ${REASON}\n${before}${pragma}`, []],
      [`// ${REASON}\n\n${before}${pragma}`, [3]],
      [`${before}${ignoring(tool, '')} // ${REASON}`, [1]],
      [`${before}${ignoring(tool, ' \\"-Wall\\"')} // ${REASON}`, [1]],
      [`${before}_Pragma("${tool} diagnostic push")`, []],
      [`${before}_Pragma("${tool} diagnostic pop")`, []],
    ]);
    rows.push(
      [`int f() {\n  ${pragma}\n  return 1;\n}`, [2]],
      [`_Pragma ( "${tool}  diagnostic  ignored  \\"-Wshadow\\"" )`, [1]],
      [`// ${pragma}`, []],
      [`const char* kHelp = "${pragma.replace(/[\\"]/g, '\\$&')}";`, []],
      ['_Pragma("once")', []],
    );
    for (const [code, lines] of rows) assert.deepEqual(suppressed(await gateOn(t, { 'src/a.cpp': `${code}\nint x = 1;\n` })), lines, code);
  }
});

test('a _Pragma on a later line of a macro is found, and its reason is read', async (t) => {
  const macro = (reason) => `#define QUIET \\\n  _Pragma("GCC diagnostic push") \\\n  ${ignoring('GCC')}${reason}\nint x = 1;\n`;
  assert.equal(suppressed(await gateOn(t, { 'src/a.cpp': macro('') })).length, 1);
  assert.equal(suppressed(await gateOn(t, { 'src/a.cpp': macro(` /* ${REASON} */`) })).length, 0);
});

test('a reasoned _Pragma fails in a benchmark, an old one is silent, and a file too large to parse is read by line', async (t) => {
  const reasoned = `${ignoring('GCC')} // ${REASON}\n`;
  const r = cppRepo(t);
  r.write({ 'src/a.cpp': reasoned });
  assert.deepEqual([suppressed(await r.gate()), suppressed(await r.gate({ mode: 'benchmark' }))], [[], [1]]);
  const old = `${ignoring('GCC')}\n`;
  assert.deepEqual(suppressed(await gateOn(t, { 'src/a.cpp': `${old}int x = 1;\n${ignoring('clang')}\n` }, { 'src/a.cpp': old })), [3]);
  const large = `${'int filler_name_for_a_long_line = 0;\n'.repeat(15000)}${old}`;
  assert.deepEqual(suppressed(await gateOn(t, { 'src/a.cpp': large })), [15001]);
});

test('a _Pragma is read wherever the parser puts it and however its string is written', async (t) => {
  const pragma = ignoring('GCC');
  const rows = [
    ['in a class', `class A {\n  ${pragma}\n  int f();\n};`, [2]],
    ['in a class, with a reason above', `class A {\n  // ${REASON}\n  ${pragma}\n  int f();\n};`, []],
    ['amid parameters', `void f(int a,\n  ${pragma}\n  int b);`, [2]],
    ['in a macro\'s argument', `WRAP(${pragma})`, [1]],
    ['a raw string', '_Pragma(R"(GCC diagnostic ignored "-Wshadow")")', [1]],
    ['a raw string with a reason', `_Pragma(R"x(GCC diagnostic ignored "-Wshadow")x") // ${REASON}`, []],
    ['a raw string in a macro', '#define QUIET _Pragma(R"(GCC diagnostic ignored "-Wshadow")")', [1]],
    ['a wide string', `${pragma.replace('(', '(L')}`, [1]],
    ['a comment before its string', `${pragma.replace('(', '(/* a */')}`, [1]],
    ['a comment before its string, in a macro', `#define QUIET ${pragma.replace('(', '(/* a */')}`, [1]],
    ['its string on a continued line', `${pragma.replace('(', ' \\\n(')}`, [1]],
    ['after text that is not ASCII', `// é 😀\nconst char* a = "é😀"; /* é😀 */ ${pragma}`, [2]],
    ['two on one line', `int f() { ${pragma} int a = 1; ${pragma} return a; }`, [1, 1]],
    ['a reason after another _Pragma', `_Pragma("GCC diagnostic push")\n// ${REASON}\n${pragma}`, []],
    ['a reason over two lines', `// the wire\n// needs\n${pragma}`, []],
    ['a reason in front of it', `/* ${REASON} */ ${pragma}`, []],
    ['a reason below it', `${pragma}\n// ${REASON}`, [1]],
    ['a string in a macro that shows one', `#define HELP "${pragma.replace(/[\\"]/g, '\\$&')}"`, []],
    ['a longer name', pragma.replace('_Pragma', 'MY_Pragma'), []],
  ];
  for (const [name, code, lines] of rows) assert.deepEqual(suppressed(await gateOn(t, { 'src/a.cpp': `${code}\nint x = 1;\n` })), lines, name);
});

test('a _Pragma added to an old macro is reported on its own line', async (t) => {
  const macro = (more) => `#define QUIET \\\n  _Pragma("GCC diagnostic push")${more}\nint x = 1;\n`;
  const report = await gateOn(t, { 'src/a.cpp': macro(` \\\n  ${ignoring('GCC')}`) }, { 'src/a.cpp': macro('') });
  assert.deepEqual(suppressed(report), [3]);
});

test('a NOSONAR in a file too large to parse is reported once, also inside a block comment', async (t) => {
  const large = `${'int filler_name_for_a_long_line = 0;\n'.repeat(15000)}int a; // see NOSONAR\n/*\n NOSONAR */\n`;
  assert.deepEqual(suppressed(await gateOn(t, { 'src/a.cpp': large })), [15001, 15003]);
});

test('a macro of escaped quotes or unclosed _Pragma strings, just under the size cap, is read in under two seconds of processor time', () => {
  for (const part of ['\\"', "\\'", '_Pragma("\\"', '_Pragma(R"x(', '_Pragma ']) {
    const text = `#define Q ${part.repeat(Math.floor((512 * 1024 - 20) / part.length))}`;
    const before = process.cpuUsage();
    assert.deepEqual(suppressionsIn(text), [], part);
    const { user, system } = process.cpuUsage(before);
    assert.ok(user + system < 2_000_000, `${part}: ${Math.round((user + system) / 1000)} ms`);
  }
});

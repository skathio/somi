// What the C++ grammar alone does not give the gate: macros it cannot see through, functions under an error of their file, and the forms
// a function takes beside the plain ones.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withoutMacros } from '../scripts/lib/quality/cpp-macros.mjs';
import { cppRepo, everyFinding, gateOn, ofRule, parseCpp, times, unitsIn } from './cpp-harness.mjs';

const names = async (code) => (await unitsIn(code)).map((u) => u.name);
const deep = `${times(5, (i) => `if (a > ${i}) { `).join('')}g();${' }'.repeat(5)}`;

test('a macro before a class, before a function or alone on a line does not hide what follows it', async () => {
  const method = '  int size() const { return 1; }\n';
  const rows = [
    [`class CACHE_EXPORT Cache {\n${method}};`, ['Cache::size']],
    [`class CACHE_EXPORT Cache final : public Base {\n${method}};`, ['Cache::size']],
    [`struct CACHE_API(1) CACHE_ALIGNED Cache<int> {\n${method}};`, ['Cache<int>::size']],
    ['CACHE_INLINE void Cache::Insert(int key) { Put(key); }', ['Cache::Insert']],
    [`CACHE_NAMESPACE_BEGIN\nnamespace rows {\nclass Cache {\n${method}};\n}\nCACHE_NAMESPACE_END\n`, ['Cache::size']],
  ];
  for (const [code, expected] of rows) assert.deepEqual(await names(code), expected, code);
});

test('blanking a macro moves nothing, and leaves a name in capitals that is no macro', () => {
  const code = 'class CACHE_EXPORT\n    Cache {\n};\nCACHE_INLINE void f() {}\n';
  const lengths = (text) => text.split('\n').map((l) => l.length);
  assert.deepEqual(lengths(withoutMacros(code)), lengths(code));
  assert.doesNotMatch(withoutMacros(code), /CACHE_/);
  for (const same of ['class LRU final {\n};', 'class LRU {\n};', 'struct RECT area;', '  MAX_ROWS\n', 'MAX_ROWS = Read(1);', 'HANDLE Open(int a) {}']) assert.equal(withoutMacros(same), same);
});

test('blanking macros takes time in proportion to the text', () => {
  // Each repeats the start of a match that never completes. A cost that grew with the square of the text would not end in the test run.
  for (const part of ['class AB ', 'class A(', 'class A b<', 'AB ', 'AB\n', 'AB x ']) assert.equal(typeof withoutMacros(part.repeat(500000 / part.length)), 'string', part);
});

test('a class behind a macro the gate does not know is not a function', async () => {
  assert.deepEqual(await names('class cache_export Cache {\n  int size() const { return 1; }\n};'), ['size']);
});

test('C++ functions beside the plain forms are named and counted', async () => {
  const rows = [
    ['a class in a class', 'class Outer {\n  struct Inner {\n    void Run() { g(); }\n  };\n};', ['Outer::Inner::Run', 0]],
    ['a class in a namespace', 'namespace rows {\nclass Cache {\n  void Run() { g(); }\n};\n}', ['Cache::Run', 0]],
    ['a conversion operator', 'Cache::operator bool() const { return ok_; }', ['Cache::operator bool', 0]],
    ['a friend', 'class Cache {\n  friend void Swap(Cache& a, Cache& b) { g(); }\n};', ['Swap', 2]],
    ['a function that returns a function', 'void (*Pick(int a, int b))(int) { return 0; }', ['Pick', 2]],
    ['a function that takes nothing, as C writes it', 'void Run(void) { g(); }', ['Run', 0]],
    ['any number of arguments', 'void Log(const char* format, ...) { g(); }', ['Log', 2]],
    ['a parameter pack', 'template <typename... T>\nvoid Log(int level, T&&... rest) { g(); }', ['Log', 2]],
    ['a template argument with a comment in it', 'template <>\nstruct Hash<int  // the key\n> {\n  int Run(int a) { return a; }\n};', ['Hash<int >::Run', 1]],
    ['a lambda with a name', 'auto twice = [](int a) { return a + a; };', ['twice', 1]],
  ];
  for (const [name, code, expected] of rows) assert.deepEqual((await unitsIn(code)).map((u) => [u.name, u.params]), [expected], name);
  assert.deepEqual(await names('class Cache {\n  Cache() = default;\n  Cache(const Cache&) = delete;\n};'), [], 'no body');
});

test('boolean operators spelled as words, a try around a whole constructor, and a method that calls itself are scored', async () => {
  const [words] = await unitsIn('void f(int a) { if (a and b and c or d) { g(); } }');
  assert.deepEqual([words.cognitive, words.conditions], [3, 3]);
  assert.equal((await unitsIn('Cache::Cache(int a) try : a_(a) { g(); } catch (...) { h(); }'))[0].cognitive, 1);
  assert.equal((await unitsIn('int Cache::Count(int n) { return Count(n - 1); }'))[0].cognitive, 1);
});

test('two overloads that differ only in const are told apart', async () => {
  const [plain, constant] = await unitsIn('int& Cache::At(int i) { return a[i]; }\nconst int& Cache::At(int i) const { return a[i]; }');
  assert.equal(plain.name, constant.name);
  assert.notEqual(plain.signature, constant.signature);
});

test('functions read whole under an error of their file are still followed', async () => {
  const parsed = await parseCpp(`namespace rows {\n${times(3, (i) => `int f${i}(int a) {\n  return a;\n}\n`).join('')}#if A\nvoid Broken() {\n#else\nvoid Other() {\n#endif\n`);
  assert.ok(parsed.errors.length > 0);
  assert.ok(parsed.errors.every(([a]) => a === 1 || a > 10), JSON.stringify(parsed.errors));
  parsed.tree.delete();
});

test('unanalyzed names the added lines the parser could not follow, stays silent on old ones, and fails in a benchmark', async (t) => {
  const broken = 'void Broken() {\n  int x = 1 @ 2;\n}\n';
  const r = cppRepo(t, { 'src/a.cpp': broken });
  r.write({ 'src/a.cpp': `${broken}int f(int a) { ${deep} return a; }\n` });
  const old = await r.gate();
  assert.deepEqual([ofRule(old, 'unanalyzed'), ofRule(old, 'depth').length], [[], 1]);
  const report = await gateOn(t, { 'src/a.cpp': broken });
  assert.deepEqual(ofRule(report, 'unanalyzed').map((f) => [f.line, f.reason]), [[2, 'the parser could not follow these lines: 2']]);
  assert.equal(report.ok, true);
  const many = await gateOn(t, { 'src/a.cpp': times(12, () => broken).join('') });
  assert.match(ofRule(many, 'unanalyzed')[0].reason, /: 2, 5, .*, 29, and 2 more$/);
  r.write({ 'src/b.cpp': broken });
  const benchmark = await r.gate({ mode: 'benchmark' });
  assert.deepEqual(benchmark.violations.filter((f) => f.rule === 'unanalyzed').map((f) => f.file), ['src/b.cpp']);
});

test('rules written for other languages do not read C++', async (t) => {
  // fit is a focused test in JavaScript, and a throw of a number a literal thrown in place of an error.
  assert.deepEqual(everyFinding(await gateOn(t, { 'src/a_test.cpp': 'void Run() {\n  fit(1);\n}\n', 'src/a.cpp': 'void Run() {\n  throw 1;\n}\n' })), []);
});

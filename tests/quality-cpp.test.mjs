// C++ in the quality gate: which files are read as C++, what counts as a function and what it is called, the limits it is held to, the
// file limits, copies among C++ files, code the parser cannot follow, and which C++ files are tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isTest } from '../scripts/lib/quality/gate.mjs';
import { limitsFor } from '../scripts/lib/quality/limits.mjs';
import { languageOf, verifiedFile } from '../scripts/lib/quality/parse.mjs';
import { repoQuality } from '../scripts/lib/quality/repo.mjs';
import { snapshotTree } from '../scripts/lib/git-tree.mjs';
import { CLOCK, cppRepo, everyFinding, gateOn, ofRule, parseCpp, times, unitsIn } from './cpp-harness.mjs';
import { REPO } from './helpers.mjs';

const VENDOR = path.join(REPO, 'scripts', 'vendor', 'tree-sitter');
const GRAMMAR = 'tree-sitter-cpp.wasm';

test('each C++ extension is read as one language, whatever its case, and a .c file is not covered', async (t) => {
  const cpp = languageOf('src/a.cpp');
  assert.notEqual(cpp, null);
  for (const ext of ['cpp', 'cc', 'cxx', 'hpp', 'hh', 'hxx', 'h', 'CPP']) {
    assert.equal(languageOf(`src/a.${ext}`), cpp, ext);
    const parsed = await parseCpp('class Cache { public: int size() const { return size_; } private: int size_ = 0; };\n', `src/a.${ext}`);
    assert.deepEqual(parsed.errors, [], ext);
    parsed.tree.delete();
  }
  assert.equal(languageOf('src/a.c'), null);
  const report = await gateOn(t, { 'src/a.c': `int f(int a) {\n${nestedIfs(6)}\n  return 0;\n}\n` });
  assert.deepEqual([report.uncovered, report.scored.files, everyFinding(report)], [['src/a.c'], 0, []]);
});

test('the C++ grammar is vendored with its provenance, and is refused when its bytes do not match the manifest', (t) => {
  const entry = JSON.parse(fs.readFileSync(path.join(VENDOR, 'manifest.json'), 'utf8')).files[GRAMMAR];
  assert.ok(entry, 'the manifest lists the C++ grammar');
  for (const key of ['package', 'version', 'tarball_integrity', 'repository', 'license', 'sha256']) assert.equal(typeof entry[key], 'string', key);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'somi-vendor-cpp-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const f of ['manifest.json', GRAMMAR]) fs.copyFileSync(path.join(VENDOR, f), path.join(dir, f));
  assert.ok(verifiedFile(GRAMMAR, dir).length > 0);
  fs.appendFileSync(path.join(dir, GRAMMAR), Buffer.from([0]));
  assert.throws(() => verifiedFile(GRAMMAR, dir), /does not match its manifest/);
});

// ------------------------------------------------------------------------------------------------- units and their names

test('each C++ function, method, constructor, destructor and operator is a unit named with its qualifier', async () => {
  const rows = [
    ['a free function', 'int add(int a, int b) { return a + b; }', ['add']],
    ['a method defined outside its class', 'void Cache::Insert(int key) { size_ += key; }', ['Cache::Insert']],
    ['a method defined in its class', 'class Cache {\n  void Insert(int key) { size_ += key; }\n  int size_;\n};', ['Cache::Insert']],
    ['a method defined in a struct', 'struct Cache {\n  void Insert(int key) { size_ += key; }\n  int size_;\n};', ['Cache::Insert']],
    ['a method that returns a pointer', 'int* Cache::Find(int key) { return slots_ + key; }', ['Cache::Find']],
    ['a method that returns a reference', 'const Name& Cache::Label() const { return label_; }', ['Cache::Label']],
    ['a method template', 'template <typename T>\nvoid Cache::Put(T value) { Store(value); }', ['Cache::Put']],
    ['a constructor outside its class', 'Cache::Cache(int size) : size_(size) { Reset(); }', ['Cache::Cache']],
    ['a constructor in its class', 'class Cache {\n  explicit Cache(int size) : size_(size) { Reset(); }\n  int size_;\n};', ['Cache::Cache']],
    ['a destructor outside its class', 'Cache::~Cache() { Reset(); }', ['Cache::~Cache']],
    ['a destructor in its class', 'class Cache {\n  ~Cache() { Reset(); }\n};', ['Cache::~Cache']],
    ['an operator outside its class', 'bool Cache::operator==(const Cache& other) const { return size_ == other.size_; }', ['Cache::operator==']],
    ['an operator in its class', 'class Cache {\n  bool operator==(const Cache& other) const { return size_ == other.size_; }\n  int size_;\n};', ['Cache::operator==']],
    ['declarations with no body', 'int add(int a, int b);\nclass Cache {\n  void Insert(int key);\n};', []],
  ];
  for (const [name, code, expected] of rows) assert.deepEqual((await unitsIn(code)).map((u) => u.name.replace(/\s+/g, '')), expected, name);
});

test('a C++ lambda is a unit of its own, which starts at the nesting around it and is left out of the function that holds it', async () => {
  const units = await unitsIn('void Run(Rows rows) {\n  for (auto row : rows) {\n    Each(row, [](int x) { if (x) { Use(x); } });\n  }\n}');
  assert.deepEqual(units.map((u) => [u.name, u.params, u.cognitive]), [['Run', 1, 1], ['<anonymous:3>', 1, 2]]);
});

// ------------------------------------------------------------------------------------------------- the measures

test('SoMi-CC v1 scores C++ as it scores the other languages', async () => {
  const rows = [
    ['nesting', 'if (a) { if (b) { if (c) { g(); } } }', 6],
    ['else if and else', 'if (a) { g(); } else if (b) { h(); } else { k(); }', 3],
    ['boolean sequences', 'if (a && b && c || d) { g(); }', 3],
    ['range-based for', 'for (auto x : xs) { for (auto y : x) { g(y); } }', 3],
    ['for, while and do', 'for (int i = 0; i < 3; ++i) { g(); }\n while (a) { g(); }\n do { g(); } while (b);', 3],
    ['catch', 'if (a) { try { g(); } catch (...) { h(); } }', 3],
    ['switch', 'switch (n) { case 1: g(); break; case 2: h(); break; default: k(); }', 1],
    ['a conditional expression', 'int x = a ? 1 : 2;', 1],
    ['goto', 'if (a) goto done;\n g();\n done: h();', 2],
    ['recursion', 'f(n - 1);', 1],
  ];
  for (const [name, body, cognitive] of rows) assert.equal((await unitsIn(`void f(int n) {\n ${body}\n}`))[0].cognitive, cognitive, name);
});

test('C++ parameters are counted, and all those with a default count as one', async () => {
  const rows = [['', 0], ['int a', 1], ['int a, const Row& b, char* c', 3], ['int a = 1', 1], ['int a, int b = 1', 2], ['int a, int b = 1, int c = 2, int d = 3', 2]];
  for (const [params, count] of rows) assert.equal((await unitsIn(`void f(${params}) { g(); }`))[0].params, count, params || 'none');
});

// ------------------------------------------------------------------------------------------------- the limits

const nestedIfs = (depth) => `  ${times(depth, (i) => `if (a > ${i}) { `).join('')}g();${' }'.repeat(depth)}`;
const method = (params, body, name = 'Insert') => `void Cache::${name}(${params}) {\n${body}\n}\n`;
const joined = (operators) => times(operators + 1, (i) => `a != ${i}`).join(' && ');
// Each limit: the rule, its value for a product function, and a method that measures exactly n.
const LIMITS = [
  ['cognitive', 15, (n) => method('int a', times(n, (i) => `  if (a > ${i}) g(${i});`).join('\n'))],
  ['depth', 4, (n) => method('int a', nestedIfs(n))],
  ['lines', 60, (n) => method('int a', times(n - 2, (i) => `  g(a, ${i});`).join('\n'))],
  ['params', 5, (n) => method(times(n, (i) => `int p${i}`).join(', '), '  g();')],
  ['condition-complexity', 3, (n) => method('int a', `  ok_ = ${joined(n)};`)],
];

test('a C++ function at a limit passes and one just over it is reported with its name, value and limit', async (t) => {
  for (const [rule, limit, make] of LIMITS) {
    const at = await gateOn(t, { 'src/cache.cpp': make(limit) });
    assert.equal(at.scored.functions, 1, `${rule} at ${limit}`);
    for (const [other] of LIMITS) assert.deepEqual(ofRule(at, other), [], `${other} with ${rule} at ${limit}`);
    const over = await gateOn(t, { 'src/cache.cpp': make(limit + 1) });
    // Whether a long condition fails or advises in C++ is for its calibration to say. The other four fail, as in every language.
    const found = rule === 'condition-complexity' ? ofRule(over, rule) : over.violations.filter((v) => v.rule === rule);
    assert.deepEqual(found.map((v) => [v.file, v.line, v.name, v.value, v.limit]), [['src/cache.cpp', 1, 'Cache::Insert', limit + 1, limit]], `${rule} over ${limit}`);
  }
});

test('overloads are matched by signature: a new one over a limit is new, and the old one beside it is not', async (t) => {
  const old = method('int a', `${nestedIfs(5)}\n  g(0);`);
  const r = cppRepo(t, { 'src/cache.cpp': old });
  r.write({ 'src/cache.cpp': `${method('int a, int b', `${nestedIfs(5)}\n  g(b);`)}${old.replace('g(0)', 'g(1)')}` });
  const report = await r.gate();
  assert.deepEqual(report.violations.filter((v) => v.rule === 'depth').map((v) => [v.name, v.line, v.before]), [['Cache::Insert', 1, undefined]]);
  assert.deepEqual(report.warnings.filter((v) => v.rule === 'depth'), [], 'the old overload did not get worse');
});

test('a C++ file is held to the file limits', async (t) => {
  // A file of functions that each measure 1, or of plain statements, so only the file's own totals move.
  const branches = (n, from = 0) => times(n, (i) => `int f${from + i}(int a) { if (a > ${from + i}) return ${from + i}; return a; }\n`).join('');
  const statements = (n) => `namespace rows {\n${times(n - 2, (i) => `int row${i} = ${i};`).join('\n')}\n}\n`;
  const rows = [
    ['file-added-cognitive', 25, {}, branches(25), branches(26)],
    ['file-cognitive', 100, { 'src/a.cpp': branches(90) }, branches(100), branches(101)],
    ['file-lines', 400, {}, statements(400), statements(401)],
    ['file-added-lines', 300, {}, statements(300), statements(301)],
  ];
  for (const [rule, limit, base, at, over] of rows) {
    const files = { 'README.txt': 'base\n', ...base };
    assert.deepEqual(ofRule(await gateOn(t, { 'src/a.cpp': at }, files), rule), [], `${rule} at ${limit}`);
    assert.deepEqual(ofRule(await gateOn(t, { 'src/a.cpp': over }, files), rule).map((v) => [v.file, v.value, v.limit]), [['src/a.cpp', limit + 1, limit]], `${rule} over ${limit}`);
  }
});

test('the report on the whole codebase scores C++ too', async (t) => {
  const r = cppRepo(t, { 'src/cache.cpp': method('int a', nestedIfs(5)) });
  const report = await repoQuality(r.dir, { rev: snapshotTree(r.dir), limits: limitsFor('repo'), now: CLOCK });
  assert.deepEqual(report.scored, { files: 1, functions: 1 });
  assert.deepEqual(report.violations.filter((v) => v.rule === 'depth').map((v) => [v.file, v.name, v.value]), [['src/cache.cpp', 'Cache::Insert', 5]]);
});

// ------------------------------------------------------------------------------------------------- copies

test('copied code is looked for among C++ files, and not between C++ and another language', async (t) => {
  // The same text is a valid method in C++ and in C#.
  const copied = `int Total(int a, int b) {
  if (a > b) { a = a - b; }
  while (b > 3) { b = b / 2; }
  int c = a * b + 7;
  for (int i = 0; i < c; i++) { a += i * b; }
  switch (c) { case 1: a = b; break; case 2: b = Scale(a, 4); break; default: c = 0; break; }
  do { c--; a = Scale(b, c) - 1; } while (c > a);
  int d = a > c ? Scale(c, b) : Scale(a, a + 1);
  if (d == 9 || b != 2) { d = d % 5; } else { d = -d; }
  return a + b * (c - d);
}
`;
  const rows = [
    ['a C++ header', 'src/other.hpp', copied, 1],
    ['a C# file', 'src/Other.cs', `class Other {\n${copied}}\n`, 0],
  ];
  for (const [name, file, text, clones] of rows) {
    const report = await gateOn(t, { 'src/a.cpp': copied }, { [file]: text });
    assert.deepEqual(report.violations.filter((v) => v.rule === 'clone').map((v) => [v.file, v.other.file]), clones ? [['src/a.cpp', file]] : [], name);
    assert.equal(report.scored.files, 1, name);
  }
});

// ------------------------------------------------------------------------------------------------- code the parser cannot follow

test('added C++ lines the parser cannot follow are unanalyzed advice, and the rest of the file is still scored', async (t) => {
  const report = await gateOn(t, { 'src/cache.cpp': `${method('int a', nestedIfs(5))}\nvoid Broken() {\n  int x = 1 @ 2;\n}\n` });
  assert.deepEqual(report.warnings.filter((v) => v.rule === 'unanalyzed').map((v) => v.file), ['src/cache.cpp']);
  assert.deepEqual(report.violations.map((v) => [v.rule, v.name]), [['depth', 'Cache::Insert']]);
});

// ------------------------------------------------------------------------------------------------- tests

test('a C++ file is a test by its name or its folder', () => {
  const tests = ['src/cache_test.cpp', 'src/cache_test.cc', 'src/cache_unittest.cc', 'src/cache_unittest.cpp', 'src/test_cache.cxx', 'src/CacheTest.cpp', 'src/CacheTest.h', 'test/cache.cc', 'tests/cache.cpp'];
  const product = ['src/cache.cpp', 'src/latest.cc', 'src/contest.cpp', 'src/unittest_runner.cc', 'src/testing.h'];
  for (const file of tests) assert.equal(isTest(file), true, file);
  for (const file of product) assert.equal(isTest(file), false, file);
});

test('a C++ test gets the test limits: longer functions and any number of parameters, and less complexity', async (t) => {
  const [branching, , long, wide] = LIMITS.map(([, , make]) => make);
  // [rule, code, whether product code passes, whether a test passes]
  const rows = [
    ['cognitive', branching(8), true, true],
    ['cognitive', branching(9), true, false],
    ['lines', long(150), false, true],
    ['lines', long(151), false, false],
    ['params', wide(6), false, true],
  ];
  for (const [rule, code, product, inTest] of rows) {
    for (const [file, passes] of [['src/cache.cpp', product], ['src/cache_unittest.cpp', inTest]]) {
      const report = await gateOn(t, { [file]: code });
      assert.equal(report.scored.functions, 1, file);
      assert.equal(!report.violations.some((v) => v.rule === rule), passes, `${rule} in ${file}: ${JSON.stringify(report.violations)}`);
    }
  }
});

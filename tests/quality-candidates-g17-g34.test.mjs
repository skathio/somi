// The gate candidates G-17 to G-26 and G-29 to G-34 of the 2026-12 code quality research that need no git history beyond the change,
// each under the rule name the research gives it, for the languages it names, computed as its "how to compute" field says with the
// verifier's corrections. Fail or advice is settled later, so a finding is looked for in both lists. Where the research names no rule
// for a check, the test asks only that the gate reports something on the line that holds it, and nothing on a line that does not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { qualityGate } from '../scripts/lib/quality/gate.mjs';
import { DEFAULT_LIMITS, limitsFor, resolveLimits } from '../scripts/lib/quality/limits.mjs';
import { listFiles, snapshotTree } from '../scripts/lib/git-tree.mjs';
import { makeRepo, writeFiles } from './helpers.mjs';

const NOW = '2031-01-01T00:00:00Z';

// A repository whose first commit holds `before`, with `after` written over it and the gate run on the difference at pr scope.
async function gateOn(t, after, { before = { 'README.md': 'fixture\n' }, limits = limitsFor('pr'), mode = 'project' } = {}) {
  const dir = makeRepo(t, before);
  const from = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
  writeFiles(dir, after);
  const to = snapshotTree(dir);
  const result = await qualityGate(dir, { from, to, limits, mode, scope: 'pr', now: NOW, repoFiles: listFiles(dir, to) });
  assert.deepEqual(result.unanalyzed, [], 'every fixture parses');
  return result;
}

const all = (result) => [...result.violations, ...result.warnings];
const found = async (t, after, options) => all(await gateOn(t, after, options));
const filesWith = (list, rule) => [...new Set(list.filter((f) => f.rule === rule).map((f) => f.file))].sort();
const of = (list, rule) => list.filter((f) => f.rule === rule);

// Each file in `fires` gives the rule at least once, and no file in `quiet` gives it.
async function assertFires(t, rule, { fires = {}, quiet = {}, before }) {
  const list = await found(t, { ...fires, ...quiet }, { before });
  assert.deepEqual(filesWith(list, rule), Object.keys(fires).sort(), rule);
  return list;
}

// For a check the research gives no rule name: each file in `fires` has a finding, on line `line` when one is given, and each file in
// `quiet` has none there.
async function assertFlags(t, { line, fires = {}, quiet = {} }) {
  const list = await found(t, { ...fires, ...quiet });
  const flagged = Object.keys({ ...fires, ...quiet }).filter((file) => list.some((f) => f.file === file && (line === undefined || f.line === line))).sort();
  assert.deepEqual(flagged, Object.keys(fires).sort());
}

// Every limit set to a value of its own, low enough that the fixture goes over each, so the limit a finding names says which key holds
// it. The fixture is given how far it must go.
async function limitKeyOf(t, rule, fixture) {
  const limits = limitsFor('pr');
  const keys = Object.entries(limits).flatMap(([group, values]) => Object.keys(values).map((key) => [group, key]));
  keys.forEach(([group, key], i) => { limits[group][key] = i + 1; });
  const hit = of(await found(t, fixture(keys.length + 2), { limits }), rule)[0];
  assert.ok(hit, `${rule} fires when every limit is low`);
  return keys[hit.limit - 1];
}

// A limit read from config: left out it is the default, a project may tighten it but a looser or malformed value there is ignored and
// reported, and the user's own file may loosen it.
function assertConfigurable([group, key]) {
  const strict = limitsFor('pr')[group][key];
  const name = `quality.${group}.${key}`;
  const set = (where, value) => resolveLimits({ [where]: { quality: { [group]: { [key]: value } } } });
  assert.equal(resolveLimits({}).limits[group][key], strict, 'left out, the default holds');
  const looser = set('project', strict + 1);
  assert.equal(looser.limits[group][key], strict);
  assert.ok(looser.ignored.some((i) => i.where === 'project' && i.key === name), 'a looser project value is reported');
  const tighter = set('project', strict - 1);
  assert.equal(tighter.limits[group][key], strict - 1);
  assert.ok(!tighter.ignored.some((i) => i.key === name));
  const typed = set('project', String(strict - 1));
  assert.equal(typed.limits[group][key], strict);
  assert.ok(typed.ignored.some((i) => i.key === name), 'a value of the wrong type is reported');
  assert.equal(set('global', strict + 1).limits[group][key], strict + 1, "the user's own file may loosen it");
}

const cs = (members) => `namespace App {\n  public class Job {\n${members}\n  }\n}\n`;
const csTest = (members) => `namespace App.Tests {\n  public class JobTests {\n${members}\n  }\n}\n`;

// ---------------------------------------------------------------------------------------------------------------------------- G-17

// n boolean operators in one expression.
const ops = (n, op, prefix = 'a.p') => Array.from({ length: n + 1 }, (_, i) => `${prefix}${i}`).join(` ${op} `);
const conditionFixtures = {
  js: (expr) => `export function check(a, b) {\n  return ${expr};\n}\n`,
  ts: (expr) => `export function check(a: any, b: any): boolean {\n  return ${expr};\n}\n`,
  tsx: (expr) => `export function check(a: any, b: any): boolean {\n  return ${expr};\n}\n`,
  py: (expr) => `def check(a, b):\n    return ${expr}\n`,
  cs: (expr) => cs(`    public bool Check(dynamic a, dynamic b) {\n      return ${expr};\n    }`),
};
const AND = { js: '&&', ts: '&&', tsx: '&&', py: 'and', cs: '&&' };
const conditionFile = (lang, name) => (lang === 'py' ? `pkg/${name}.py` : lang === 'cs' ? `src/${name[0].toUpperCase()}${name.slice(1)}.cs` : `src/${name}.${lang}`);
const LANGS = Object.keys(conditionFixtures);

// The condition-complexity limit for each language, as the gate reports it on a function far over it.
async function conditionLimits(t) {
  const list = await found(t, Object.fromEntries(LANGS.map((lang) => [conditionFile(lang, 'wide'), conditionFixtures[lang](ops(60, AND[lang]))])));
  const limits = {};
  for (const lang of LANGS) limits[lang] = of(list, 'condition-complexity').find((f) => f.file === conditionFile(lang, 'wide'))?.limit;
  for (const lang of LANGS) assert.ok(Number.isInteger(limits[lang]), `condition-complexity fires in ${lang}`);
  return limits;
}

test('condition-complexity counts the boolean operators of one expression, and fires just past the limit, in every language', async (t) => {
  const limits = await conditionLimits(t);
  const files = {};
  for (const lang of LANGS) {
    files[conditionFile(lang, 'none')] = conditionFixtures[lang]('a.p0');
    files[conditionFile(lang, 'one')] = conditionFixtures[lang](ops(1, AND[lang]));
    files[conditionFile(lang, 'at')] = conditionFixtures[lang](ops(limits[lang], AND[lang]));
    files[conditionFile(lang, 'past')] = conditionFixtures[lang](ops(limits[lang] + 1, AND[lang]));
  }
  const list = await found(t, files);
  assert.deepEqual(filesWith(list, 'condition-complexity'), LANGS.map((lang) => conditionFile(lang, 'past')).sort());
  for (const f of of(list, 'condition-complexity')) assert.equal(f.value, limits[LANGS.find((lang) => conditionFile(lang, 'past') === f.file)] + 1, f.file);
});

test('condition-complexity counts || and a conditional expression as well as &&', async (t) => {
  const limits = await conditionLimits(t);
  const OR = { js: '||', ts: '||', tsx: '||', py: 'or', cs: '||' };
  const ternary = { js: (c) => `(${c}) ? 1 : 2`, ts: (c) => `(${c}) ? 1 : 2`, tsx: (c) => `(${c}) ? 1 : 2`, py: (c) => `1 if (${c}) else 2`, cs: (c) => `(${c}) ? true : false` };
  const files = {};
  for (const lang of LANGS) {
    files[conditionFile(lang, 'or')] = conditionFixtures[lang](ops(limits[lang] + 1, OR[lang]));
    files[conditionFile(lang, 'ternaryAt')] = conditionFixtures[lang](ternary[lang](ops(limits[lang] - 1, AND[lang])));
    files[conditionFile(lang, 'ternaryPast')] = conditionFixtures[lang](ternary[lang](ops(limits[lang], AND[lang])));
  }
  const list = await found(t, files);
  const expected = LANGS.flatMap((lang) => [conditionFile(lang, 'or'), conditionFile(lang, 'ternaryPast')]).sort();
  assert.deepEqual(filesWith(list, 'condition-complexity'), expected);
});

test('condition-complexity takes the largest expression of a function, not the sum of them', async (t) => {
  const limits = await conditionLimits(t);
  const two = {
    js: (n) => `export function check(a, b) {\n  const x = ${ops(n, '&&')};\n  return x && (${ops(n - 1, '&&', 'b.q')});\n}\n`,
    py: (n) => `def check(a, b):\n    x = ${ops(n, 'and')}\n    return x and (${ops(n - 1, 'and', 'b.q')})\n`,
    cs: (n) => cs(`    public bool Check(dynamic a, dynamic b) {\n      var x = ${ops(n, '&&')};\n      return x && (${ops(n - 1, '&&', 'b.q')});\n    }`),
  };
  const files = { 'src/two.js': two.js(limits.js), 'pkg/two.py': two.py(limits.py), 'src/Two.cs': two.cs(limits.cs) };
  assert.deepEqual(filesWith(await found(t, files), 'condition-complexity'), []);
});

test('condition-complexity starts a new count inside call arguments, a nested function, an object literal and JSX', async (t) => {
  const limits = await conditionLimits(t);
  const [js, py, c] = [limits.js, limits.py, limits.cs];
  const files = {
    'src/call.js': conditionFixtures.js(`${ops(js - 1, '&&')} && f(${ops(js, '&&', 'b.q')})`),
    'src/arrow.js': conditionFixtures.js(`${ops(js - 1, '&&')} && (() => ${ops(js, '&&', 'b.q')})`),
    'src/object.js': conditionFixtures.js(`${ops(js - 1, '&&')} && { v: ${ops(js, '&&', 'b.q')} }`),
    'src/view.tsx': conditionFixtures.tsx(`${ops(limits.tsx - 1, '&&')} && <div>{${ops(limits.tsx, '&&', 'b.q')}}</div>`),
    'pkg/call.py': conditionFixtures.py(`${ops(py - 1, 'and')} and f(${ops(py, 'and', 'b.q')})`),
    'src/Call.cs': conditionFixtures.cs(`${ops(c - 1, '&&')} && F(${ops(c, '&&', 'b.q')})`),
  };
  assert.deepEqual(filesWith(await found(t, files), 'condition-complexity'), []);
});

test('condition-complexity is a function limit: a function already over that the change leaves no worse passes, and an exemption holds', async (t) => {
  const limits = await conditionLimits(t);
  const over = ops(limits.js + 2, '&&');
  const old = `export function check(a, b) {\n  return ${over};\n}\n`;
  const touched = `export function check(a, b) {\n  const unused = 1;\n  return ${over};\n}\n`;
  assert.deepEqual(of(await found(t, { 'src/old.js': touched }, { before: { 'src/old.js': old } }), 'condition-complexity'), []);
  const allowed = `// somi-gate-allow condition-complexity reason="a flat guard over the request fields" expires=2031-02-01\n${old}`;
  const result = await gateOn(t, { 'src/allowed.js': allowed });
  assert.deepEqual(of(all(result), 'condition-complexity'), []);
  assert.deepEqual(result.exemptions.filter((e) => e.rule === 'condition-complexity').map((e) => e.file), ['src/allowed.js']);
});

test('the condition-complexity limit comes from config, which a project may only tighten', async (t) => {
  assertConfigurable(await limitKeyOf(t, 'condition-complexity', (n) => ({ 'src/wide.js': conditionFixtures.js(ops(n, '&&')) })));
});

// ---------------------------------------------------------------------------------------------------------------------------- G-18

test('nested-ternary fires on a conditional expression inside another, parentheses or not, in every language', async (t) => {
  const js = (expr) => `export function pick(a, b, xs) {\n  return ${expr};\n}\n`;
  const py = (expr) => `def pick(a, b, xs):\n    return ${expr}\n`;
  const csPick = (expr) => cs(`    public object Pick(bool a, bool b) {\n      return ${expr};\n    }`);
  await assertFires(t, 'nested-ternary', {
    fires: {
      'src/inner.js': js('a ? (b ? 1 : 2) : 3'),
      'src/condition.js': js('(a ? b : xs) ? 1 : 2'),
      'src/inner.ts': js('a ? (b ? 1 : 2) : 3'),
      'src/inner.tsx': js('a ? (b ? 1 : 2) : 3'),
      'pkg/inner.py': py('(1 if b else 2) if a else 3'),
      'src/Inner.cs': csPick('a ? (b ? 1 : 2) : 3'),
    },
    quiet: {
      'src/single.js': js('a ? 1 : 2'),
      'src/arrow.js': js('a ? xs.map((x) => (x ? 1 : 2)) : xs'),
      'src/array.js': js('a ? [b ? 1 : 2] : []'),
      'src/object.js': js('a ? { v: b ? 1 : 2 } : null'),
      'src/view.tsx': js("a ? <div>{b ? 'x' : 'y'}</div> : null"),
      'pkg/single.py': py('1 if a else 2'),
      'pkg/lambda.py': py('(lambda: 1 if b else 2) if a else None'),
      'pkg/list.py': py('[1 if b else 2] if a else []'),
      'src/Single.cs': csPick('a ? 1 : 2'),
      'src/Lambda.cs': csPick('a ? (Func<int>)(() => b ? 1 : 2) : null'),
    },
  });
});

// ---------------------------------------------------------------------------------------------------------------------------- G-19

test('magic-number fires on a literal in a function equal to a named constant of the same file, in every language', async (t) => {
  const over = (value) => `export function over(x) {\n  return x > ${value};\n}\n`;
  const pyOver = (value) => `def over(x):\n    return x > ${value}\n`;
  await assertFires(t, 'magic-number', {
    fires: {
      'src/limit.js': `const LIMIT = 50;\n${over(50)}`,
      'src/limit.ts': `const LIMIT = 50;\n${over(50)}`,
      'src/limit.tsx': `const LIMIT = 50;\n${over(50)}`,
      'pkg/limit.py': `LIMIT = 50\n\n\n${pyOver(50)}`,
      'pkg/rate.py': 'RATE = 0.25\n\n\ndef cut(x):\n    return x * 0.25\n',
      'src/Limit.cs': cs('    const int Limit = 50;\n    public bool Over(int x) { return x > 50; }'),
    },
    quiet: {
      'src/named.js': `const LIMIT = 50;\n${over('LIMIT')}`,
      'src/other.js': `const LIMIT = 50;\n${over(51)}`,
      'src/zero.js': `const NONE = 0;\n${over(0)}`,
      'src/one.js': `const ONE = 1;\n${over(1)}`,
      'src/two.js': `const TWO = 2;\n${over(2)}`,
      'src/let.js': `let limit = 50;\nlimit += 1;\n${over(50)}`,
      'src/local.js': 'export function over(x) {\n  const limit = 50;\n  return x > 50 && x > limit;\n}\n',
      'src/module.js': 'const LIMIT = 50;\nexport const other = 50;\nexport const both = LIMIT + other;\n',
      'pkg/lower.py': `limit = 50\n\n\n${pyOver(50)}`,
      'pkg/two.py': `TWO = 2\n\n\n${pyOver(2)}`,
      'src/Other.cs': cs('    const int Limit = 50;\n    public bool Over(int x) { return x > 51; }'),
    },
  });
});

test('magic-number fires only on a literal the change added, wherever the constant came from', async (t) => {
  const before = { 'src/limit.js': 'const LIMIT = 50;\nexport function over(x) {\n  return x > LIMIT;\n}\n', 'src/old.js': 'const LIMIT = 50;\nexport function over(x) {\n  return x > 50;\n}\n' };
  const after = { 'src/limit.js': 'const LIMIT = 50;\nexport function over(x) {\n  return x > 50;\n}\n', 'src/old.js': 'const LIMIT = 50;\nexport function over(x) {\n  return x > 50;\n}\nexport const version = 2;\n' };
  assert.deepEqual(filesWith(await found(t, after, { before }), 'magic-number'), ['src/limit.js']);
});

test('magic-number leaves test files alone, where literal data is written on purpose', async (t) => {
  const seeded = 'const CAP = 1000;\nexport function seeds() {\n  return [1000 + 3, 1000 + 4];\n}\n';
  await assertFires(t, 'magic-number', { fires: { 'src/seeds.js': seeded }, quiet: { 'tests/seeds.test.js': seeded, 'tests/test_seeds.py': 'CAP = 1000\n\n\ndef test_seeds():\n    assert 1000 + 3 > CAP\n' } });
});

// ---------------------------------------------------------------------------------------------------------------------------- G-20

const jsTest = (body) => `import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport { load } from '../src/load.js';\n\ntest('loads', () => {\n  const x = load();\n  const y = load();\n${body}\n});\n`;
const pyTest = (body) => `from pkg.load import load\n\n\ndef test_loads():\n    x = load()\n    y = load()\n${body}\n`;
const pyCase = (body) => `import unittest\n\nfrom pkg.load import load\n\n\nclass LoadTest(unittest.TestCase):\n    def test_loads(self):\n        x = load()\n        y = load()\n${body}\n`;
const csFact = (body) => csTest(`    [Fact]\n    public void Loads() {\n      var x = Load();\n      var y = Load();\n${body}\n    }`);

test('trivial-assertion fires on an assertion in a test that cannot fail, in JavaScript, TypeScript, Python and C#', async (t) => {
  await assertFires(t, 'trivial-assertion', {
    fires: {
      'tests/assert-true.test.js': jsTest('  assert(true);'),
      'tests/ok-true.test.js': jsTest('  assert.ok(true);'),
      'tests/equal-same.test.js': jsTest('  assert.equal(x, x);'),
      'tests/expect-literals.test.js': jsTest('  expect(1).toBe(1);'),
      'tests/expect-same.test.js': jsTest('  expect(x).toEqual(x);'),
      'tests/expect-same.test.ts': jsTest('  expect(x).toBe(x);'),
      'tests/test_assert_true.py': pyTest('    assert True'),
      'tests/test_assert_literal.py': pyTest('    assert "loaded"'),
      'tests/test_assert_true_call.py': pyCase('        self.assertTrue(True)'),
      'tests/test_assert_equal_same.py': pyCase('        self.assertEqual(x, x)'),
      'tests/IsTrueTests.cs': csFact('      Assert.IsTrue(true);'),
    },
    quiet: {
      'tests/equal-other.test.js': jsTest('  assert.equal(x, y);'),
      'tests/equal-value.test.js': jsTest('  assert.equal(x, 3);'),
      'tests/ok-value.test.js': jsTest('  assert.ok(x);'),
      'tests/expect-value.test.js': jsTest('  expect(x).toBe(3);'),
      'tests/test_assert_compare.py': pyTest('    assert x == 3'),
      'tests/test_assert_equal_other.py': pyCase('        self.assertEqual(x, y)'),
      'tests/AreEqualTests.cs': csFact('      Assert.AreEqual(x, x);'),
      'tests/IsTrueValueTests.cs': csFact('      Assert.IsTrue(x.Ready);'),
      'src/check.js': "import assert from 'node:assert/strict';\nexport function check() {\n  assert(true);\n  return 1;\n}\n",
    },
  });
});

// ---------------------------------------------------------------------------------------------------------------------------- G-21

test('skipped-test fires on a Python or C# test skipped with no reason', async (t) => {
  const pySkip = (decorator) => `import pytest\nimport unittest\n\n\n${decorator}\ndef test_runs():\n    assert run() == 1\n`;
  const csSkip = (attribute) => csTest(`    [Test]\n    ${attribute}\n    public void Runs() { Assert.AreEqual(1, Run()); }`);
  await assertFires(t, 'skipped-test', {
    fires: {
      'tests/test_mark.py': pySkip('@pytest.mark.skip'),
      'tests/test_mark_call.py': pySkip('@pytest.mark.skip()'),
      'tests/test_unittest.py': pySkip('@unittest.skip'),
      'tests/IgnoreTests.cs': csSkip('[Ignore]'),
    },
    quiet: {
      'tests/test_reason.py': pySkip('@pytest.mark.skip(reason="the service is down this week")'),
      'tests/test_string.py': pySkip('@pytest.mark.skip("the service is down this week")'),
      'tests/test_unittest_reason.py': pySkip('@unittest.skip("the service is down this week")'),
      'tests/test_skipif.py': pySkip('@pytest.mark.skipif(sys.platform == "win32", reason="posix only")'),
      'tests/ReasonTests.cs': csSkip('[Ignore("the service is down this week")]'),
      'tests/CommentTests.cs': csSkip('[Ignore] // the service is down this week'),
    },
  });
});

test('test-without-assertion fires on a C# or Python test that asserts nothing', async (t) => {
  const csCase = (attribute, body) => csTest(`    [${attribute}]\n    public void Runs() {\n      var result = Run();\n${body}\n    }`);
  const pyRun = (body) => `import pytest\n\nfrom pkg.run import run\n\n\ndef test_runs():\n    result = run()\n${body}\n`;
  await assertFires(t, 'test-without-assertion', {
    fires: {
      'tests/FactTests.cs': csCase('Fact', '      Log(result);'),
      'tests/TestTests.cs': csCase('Test', '      Log(result);'),
      'tests/TestMethodTests.cs': csCase('TestMethod', '      Log(result);'),
      'tests/TheoryTests.cs': csCase('Theory', '      Log(result);'),
      'tests/TestCaseTests.cs': csCase('TestCase(1)', '      Log(result);'),
      'tests/test_nothing.py': pyRun('    print(result)'),
    },
    quiet: {
      'tests/AssertTests.cs': csCase('Fact', '      Assert.Equal(1, result);'),
      'tests/ShouldTests.cs': csCase('Fact', '      result.Should().Be(1);'),
      'tests/VerifyTests.cs': csCase('Fact', '      mock.Verify(m => m.Save(result));'),
      'tests/ReceivedTests.cs': csCase('Fact', '      store.Received().Save(result);'),
      'tests/ThrowsTests.cs': csCase('Fact', '      Assert.Throws<InvalidOperationException>(() => Run(result));'),
      'tests/HelperTests.cs': csTest('    public void Helper() {\n      var result = Run();\n      Log(result);\n    }'),
      'tests/test_assert.py': pyRun('    assert result == 1'),
      'tests/test_raises.py': pyRun('    with pytest.raises(ValueError):\n        run(result)'),
      'tests/test_self.py': 'import unittest\n\nfrom pkg.run import run\n\n\nclass RunTest(unittest.TestCase):\n    def test_runs(self):\n        self.assertEqual(run(), 1)\n',
      'tests/test_mock.py': pyRun('    result.save.assert_called_once()'),
      'tests/test_helper.py': 'from pkg.run import run\n\n\ndef helper():\n    print(run())\n',
    },
  });
});

test('rethrow-catch fires on a Python except whose only statement raises the caught error again', async (t) => {
  const pyExcept = (clause, handler) => `def run():\n    try:\n        return work()\n    ${clause}:\n${handler}\n`;
  await assertFires(t, 'rethrow-catch', {
    fires: {
      'pkg/bare.py': pyExcept('except ValueError', '        raise'),
      'pkg/alias.py': pyExcept('except ValueError as e', '        raise e'),
    },
    quiet: {
      'pkg/cleanup.py': pyExcept('except ValueError', '        cleanup()\n        raise'),
      'pkg/wrapped.py': pyExcept('except ValueError as e', '        raise RuntimeError("load failed") from e'),
      'pkg/other.py': pyExcept('except ValueError as e', '        raise other'),
    },
  });
});

// ---------------------------------------------------------------------------------------------------------------------------- G-22

test('console fires on Console.Write or Console.WriteLine added to C# product code, outside a program that declares Main', async (t) => {
  const run = (body) => cs(`    public void Run() {\n${body}\n    }`);
  await assertFires(t, 'console', {
    fires: {
      'src/WriteLine.cs': run('      Console.WriteLine("loaded");'),
      'src/Write.cs': run('      Console.Write("loaded");'),
    },
    quiet: {
      'src/Main.cs': cs('    public static void Main(string[] args) {\n      Console.WriteLine("loaded");\n    }'),
      'src/ReadLine.cs': cs('    public string Run() {\n      return Console.ReadLine();\n    }'),
      'src/Logger.cs': run('      _logger.LogInformation("loaded");'),
      'tests/JobTests.cs': csTest('    [Fact]\n    public void Runs() {\n      Console.WriteLine("loaded");\n      Assert.True(Run());\n    }'),
    },
  });
});

test('a C# async method that returns void is reported, except an override, a virtual method, an event handler or an On name', async (t) => {
  await assertFlags(t, {
    line: 3,
    fires: {
      'src/Load.cs': cs('    public async void Load() { await Task.Delay(1); }'),
      'src/Static.cs': cs('    public static async void Refresh() { await Task.Delay(1); }'),
    },
    quiet: {
      'src/Task.cs': cs('    public async Task Load() { await Task.Delay(1); }'),
      'src/Sync.cs': cs('    public void Load() { Task.Delay(1).Wait(); }'),
      'src/Override.cs': cs('    public override async void Load() { await Task.Delay(1); }'),
      'src/Virtual.cs': cs('    public virtual async void Load() { await Task.Delay(1); }'),
      'src/Handler.cs': cs('    public async void Saved(object sender, EventArgs e) { await Save(sender, e); }'),
      'src/Routed.cs': cs('    public async void Clicked(object sender, RoutedEventArgs e) { await Save(sender, e); }'),
      'src/OnName.cs': cs('    public async void OnLoaded() { await Task.Delay(1); }'),
    },
  });
});

// ---------------------------------------------------------------------------------------------------------------------------- G-23

const pragmaFile = (directive) => `${directive}\n${cs('    public int Run() { return 1; }')}`;
const suppressFile = (attribute) => cs(`    ${attribute}\n    public int Run() { return 1; }`);

test('suppression fires on an added C# #pragma warning disable, [SuppressMessage] or [UnconditionalSuppressMessage] that gives no reason', async (t) => {
  await assertFires(t, 'suppression', {
    fires: {
      'src/Bare.cs': pragmaFile('#pragma warning disable CS0618'),
      'src/Short.cs': pragmaFile('#pragma warning disable CS0618 // obsolete'),
      'src/Everything.cs': pragmaFile('#pragma warning disable // the generated code is noisy here'),
      'src/EverythingAbove.cs': pragmaFile('// The generated code is noisy here.\n#pragma warning disable'),
      'src/Gap.cs': pragmaFile('// Calls the old API on purpose.\n\n#pragma warning disable CS0618'),
      'src/Attribute.cs': suppressFile('[SuppressMessage("Design", "CA1031")]'),
      'src/ShortJustification.cs': suppressFile('[SuppressMessage("Design", "CA1031", Justification = "obsolete")]'),
      'src/Unconditional.cs': suppressFile('[UnconditionalSuppressMessage("Trimming", "IL2026")]'),
      'src/QualifiedUnconditional.cs': suppressFile('[System.Diagnostics.CodeAnalysis.UnconditionalSuppressMessageAttribute("AOT", "IL3050")]'),
    },
    quiet: {
      'src/Reasoned.cs': pragmaFile('#pragma warning disable CS0618 // calls the old API on purpose'),
      'src/ReasonedAbove.cs': pragmaFile('// The old API is the one the host still\n// calls,\n#pragma warning disable CS0618'),
      'src/Stars.cs': pragmaFile(`#pragma warning disable CS0618 /* the old API, on purpose ${'*'.repeat(100_000)}*/`),
      'src/Nine.cs': pragmaFile('#pragma warning disable CS0618 // deprecate'),
      'src/Restore.cs': pragmaFile('#pragma warning restore CS0618'),
      'src/Nullable.cs': pragmaFile('#nullable disable'),
      'src/Checksum.cs': pragmaFile('#pragma checksum "Job.cs" "{406EA660-64CF-4C82-B6F0-42D48172A799}" "ab007f1d23d9"'),
      'src/Justified.cs': suppressFile('[SuppressMessage("Design", "CA1031", Justification = "the caller logs every failure")]'),
      'src/NineJustification.cs': suppressFile('[SuppressMessage("Design", "CA1031", Justification = "deprecate")]'),
      'src/UnconditionalJustified.cs': suppressFile('[UnconditionalSuppressMessage("Trimming", "IL2026", Justification = "WriteTo without converters is safe.")]'),
      'src/SuppressMessageLike.cs': suppressFile('[MySuppressMessage("Design", "CA1031")]'),
    },
  });
});

test('a C# suppression is held to the suppressions limit, only where the change added it, and always in a benchmark', async (t) => {
  const list = await found(t, { 'src/Bare.cs': pragmaFile('#pragma warning disable CS0618') });
  assert.deepEqual(of(list, 'suppression').map((f) => [f.line, f.limit]), [[1, DEFAULT_LIMITS.suppressions.added]]);
  const old = pragmaFile('#pragma warning disable CS0618');
  assert.deepEqual(of(await found(t, { 'src/Old.cs': old.replace('return 1', 'return 2') }, { before: { 'src/Old.cs': old } }), 'suppression'), []);
  const reasoned = { 'src/Reasoned.cs': pragmaFile('#pragma warning disable CS0618 // calls the old API on purpose') };
  assert.deepEqual(filesWith((await gateOn(t, reasoned, { mode: 'benchmark' })).violations, 'suppression'), ['src/Reasoned.cs']);
});

// ---------------------------------------------------------------------------------------------------------------------------- G-24

const csMethods = (n) => Array.from({ length: n }, (_, i) => `    public int M${i}() { return ${i}; }`).join('\n');
const csType = (kind, body) => `namespace App {\n  public ${kind} Box {\n${body}\n  }\n}\n`;

test('class-methods fires on a C# class, struct or record over the method limit, and not at it', async (t) => {
  const limit = DEFAULT_LIMITS.design.class_methods;
  await assertFires(t, 'class-methods', {
    fires: {
      'src/Class.cs': csType('class', csMethods(limit + 1)),
      'src/Struct.cs': csType('struct', csMethods(limit + 1)),
      'src/Record.cs': csType('record', csMethods(limit + 1)),
    },
    quiet: {
      'src/AtLimit.cs': csType('class', csMethods(limit)),
      'tests/BoxTests.cs': csType('class', csMethods(limit + 1)),
    },
  });
});

test('class-lines fires on a C# class over the line limit', async (t) => {
  const fields = (n) => Array.from({ length: n }, (_, i) => `    public int F${i};`).join('\n');
  await assertFires(t, 'class-lines', {
    fires: { 'src/Long.cs': csType('class', fields(DEFAULT_LIMITS.design.class_lines + 20)) },
    quiet: { 'src/Short.cs': csType('class', fields(40)) },
  });
});

test('interface-members fires on a C# interface over the member limit, and not at it', async (t) => {
  const limit = DEFAULT_LIMITS.design.interface_members;
  const iface = (n) => `namespace App {\n  public interface IBox {\n${Array.from({ length: n }, (_, i) => `    int M${i}();`).join('\n')}\n  }\n}\n`;
  await assertFires(t, 'interface-members', { fires: { 'src/IWide.cs': iface(limit + 1) }, quiet: { 'src/IAtLimit.cs': iface(limit) } });
});

test('type-switch fires on a C# is chain, a switch expression on types or a GetType chain over the branch limit', async (t) => {
  assert.equal(DEFAULT_LIMITS.design.type_tests, 2, 'the fixtures below hold three and two branches');
  const area = (body) => cs(`    public object Area(object shape) {\n${body}\n      return null;\n    }`);
  const isChain = (types) => types.map((type, i) => `      ${i ? 'else ' : ''}if (shape is ${type} v${i}) { return v${i}; }`).join('\n');
  const arms = (types) => `      return shape switch {\n${types.map((type, i) => `        ${type} v${i} => v${i},`).join('\n')}\n        _ => null,\n      };`;
  const typeOf = (types) => types.map((type, i) => `      ${i ? 'else ' : ''}if (shape.GetType() == typeof(${type})) { return ${i}; }`).join('\n');
  const three = ['Circle', 'Square', 'Triangle'];
  const two = ['Circle', 'Square'];
  await assertFires(t, 'type-switch', {
    fires: { 'src/IsChain.cs': area(isChain(three)), 'src/Arms.cs': area(arms(three)), 'src/TypeOf.cs': area(typeOf(three)) },
    quiet: { 'src/IsTwo.cs': area(isChain(two)), 'src/ArmsTwo.cs': area(arms(two)), 'src/TypeOfTwo.cs': area(typeOf(two)), 'tests/AreaTests.cs': area(isChain(three)) },
  });
});

// ---------------------------------------------------------------------------------------------------------------------------- G-25

test('cycle fires on a Python import that closes a loop, and leaves out imports in a function body or under TYPE_CHECKING', async (t) => {
  const go = 'def go():\n    return 1\n';
  const uses = (imports, other) => `${imports}\n\n\n${go}\n\ndef again():\n    return ${other}()\n`;
  const before = {
    'pkg/a.py': uses('from pkg.b import go as b_go', 'b_go'), 'pkg/b.py': go,
    'pkg/c.py': uses('from .d import go as d_go', 'd_go'), 'pkg/d.py': go,
    'pkg/e.py': uses('import pkg.f', 'pkg.f.go'), 'pkg/f.py': go,
    'pkg/g.py': uses('from pkg.h import go as h_go', 'h_go'), 'pkg/h.py': go,
    'pkg/i.py': uses('from pkg.j import go as j_go', 'j_go'), 'pkg/j.py': go,
  };
  const after = {
    'pkg/b.py': uses('from pkg.a import again', 'again'),
    'pkg/d.py': uses('from .c import again', 'again'),
    'pkg/f.py': uses('import pkg.e', 'pkg.e.again'),
    'pkg/h.py': `${go}\n\ndef again():\n    from pkg.g import again as g_again\n    return g_again()\n`,
    'pkg/j.py': `from typing import TYPE_CHECKING\n\nif TYPE_CHECKING:\n    from pkg.i import again\n\n\n${go}`,
  };
  assert.deepEqual(filesWith(await found(t, after, { before }), 'cycle'), ['pkg/b.py', 'pkg/d.py', 'pkg/f.py']);
});

test('a Python import that adds an edge inside a loop that was already there is not reported', async (t) => {
  const before = {
    'pkg/c.py': 'from pkg.d import d\n\n\ndef c():\n    return d()\n',
    'pkg/d.py': 'from pkg.e import e\n\n\ndef d():\n    return e()\n',
    'pkg/e.py': 'from pkg.c import c\n\n\ndef e():\n    return 1\n\n\ndef ce():\n    return c()\n',
  };
  const after = { 'pkg/c.py': 'from pkg.d import d\nfrom pkg.e import e\n\n\ndef c():\n    return d() + e()\n' };
  const list = await found(t, after, { before });
  assert.deepEqual([filesWith(list, 'cycle-grown'), filesWith(list, 'cycle')], [[], []]);
});

// ---------------------------------------------------------------------------------------------------------------------------- G-26

// A chain of classes, each in its own file and each extending the one before, so the last has n - 1 ancestors in the repository.
const CHAINS = {
  js: (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`src/c${i}.js`, i ? `import { C${i - 1} } from './c${i - 1}.js';\nexport class C${i} extends C${i - 1} {}\n` : 'export class C0 {}\n'])),
  ts: (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`src/t${i}.ts`, i ? `import { T${i - 1} } from './t${i - 1}';\nexport class T${i} extends T${i - 1} {}\n` : 'export class T0 {}\n'])),
  py: (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`pkg/p${i}.py`, i ? `from pkg.p${i - 1} import P${i - 1}\n\n\nclass P${i}(P${i - 1}):\n    pass\n` : 'class P0:\n    pass\n'])),
  cs: (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`src/K${i}.cs`, `namespace App {\n  public class K${i}${i ? ` : K${i - 1}` : ''} { }\n}\n`])),
};
const last = (chain) => Object.keys(chain).at(-1);

async function depthLimits(t) {
  const chains = Object.fromEntries(Object.entries(CHAINS).map(([lang, make]) => [lang, make(20)]));
  const list = await found(t, Object.assign({}, ...Object.values(chains)));
  const limits = Object.fromEntries(Object.entries(chains).map(([lang, chain]) => [lang, of(list, 'inheritance-depth').find((f) => f.file === last(chain))?.limit]));
  for (const [lang, limit] of Object.entries(limits)) assert.ok(Number.isInteger(limit), `inheritance-depth fires in ${lang}`);
  return limits;
}

test('inheritance-depth counts the ancestors defined in the repository, across files, and fires only past the limit', async (t) => {
  const limits = await depthLimits(t);
  const chains = Object.entries(CHAINS).map(([lang, make]) => make(limits[lang] + 2));
  const list = await found(t, Object.assign({}, ...chains));
  assert.deepEqual(filesWith(list, 'inheritance-depth'), chains.map(last).sort(), 'only the class one past the limit fires');
  for (const f of of(list, 'inheritance-depth')) assert.equal(f.value, f.limit + 1, f.file);
});

test('inheritance-depth leaves out a base from outside the repository and takes the deepest of several bases', async (t) => {
  const limits = await depthLimits(t);
  const external = CHAINS.js(limits.js + 1);
  external['src/c0.js'] = "import { Component } from 'react';\nexport class C0 extends Component {}\n";
  const pyExternal = CHAINS.py(limits.py + 1);
  pyExternal['pkg/p0.py'] = 'from django.db import models\n\n\nclass P0(models.Model):\n    pass\n';
  const deep = CHAINS.py(limits.py + 1);
  deep['pkg/mixed.py'] = `from pkg.p${limits.py} import P${limits.py}\n\n\nclass Shallow:\n    pass\n\n\nclass Mixed(Shallow, P${limits.py}):\n    pass\n`;
  assert.deepEqual(filesWith(await found(t, { ...external, ...pyExternal }), 'inheritance-depth'), []);
  assert.deepEqual(filesWith(await found(t, deep), 'inheritance-depth'), ['pkg/mixed.py']);
});

test('inheritance-depth fires only on a class the change touched', async (t) => {
  const limits = await depthLimits(t);
  const before = CHAINS.js(limits.js + 3);
  const after = { 'src/c0.js': 'export class C0 {}\nexport const version = 2;\n' };
  assert.deepEqual(filesWith(await found(t, after, { before }), 'inheritance-depth'), []);
});

test('the inheritance-depth limit comes from config, which a project may only tighten', async (t) => {
  assertConfigurable(await limitKeyOf(t, 'inheritance-depth', (n) => CHAINS.js(n + 1)));
});

// ---------------------------------------------------------------------------------------------------------------------------- G-29

// Product functions over several files, each of its own shape, about a hundred lines a file.
const productCode = (files) => Object.fromEntries(Array.from({ length: files }, (_, k) => [`src/steps${k}.js`, Array.from({ length: 20 }, (_, i) => `export function step${k}x${i}(value) {\n  const next = value * ${i + 3} + ${k};\n  return next - ${i};\n}\n`).join('\n')]));
const aTest = { 'tests/steps.test.js': "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport { step0x0 } from '../src/steps0.js';\n\ntest('steps', () => {\n  assert.equal(step0x0(1), 3);\n});\n" };

test('no-test-change fires on a change that adds product functions and touches no test file', async (t) => {
  assert.ok(of(await found(t, productCode(8)), 'no-test-change').length > 0, 'product functions and no test');
  assert.deepEqual(of(await found(t, { ...productCode(8), ...aTest }), 'no-test-change'), [], 'a test file in the change');
  assert.deepEqual(of(await found(t, aTest), 'no-test-change'), [], 'only tests changed');
  assert.deepEqual(of(await found(t, { 'src/version.js': 'export const VERSION = 2;\n', 'README.md': 'changed\n' }), 'no-test-change'), [], 'no function scored');
});

// ---------------------------------------------------------------------------------------------------------------------------- G-32

test('a stylesheet block that sets one property twice, other than a fallback or a custom property, is reported', async (t) => {
  await assertFlags(t, {
    fires: { 'src/twice.css': '.a {\n  color: red;\n  margin: 0;\n  color: blue;\n}\n', 'src/same.css': '.a {\n  margin: 0;\n  color: red;\n  color: red;\n}\n' },
    quiet: { 'src/fallback.css': '.a {\n  margin: 0;\n  display: flex;\n  display: grid;\n}\n', 'src/custom.css': '.a {\n  --x: 1;\n  --y: 2;\n  --x: 3;\n}\n' },
  });
});

test('a selector repeated among the rule sets of one parent is reported, whatever its spacing', async (t) => {
  await assertFlags(t, {
    fires: { 'src/again.css': '.a { color: red; }\n.b { color: blue; }\n.a { margin: 0; }\n', 'src/spaced.css': '.a .b { color: red; }\n.c { color: blue; }\n.a  .b { margin: 0; }\n', 'src/child.css': '.a > .b, .c { color: red; }\n.d { color: blue; }\n.a>.b ,.c { margin: 0; }\n' },
    quiet: { 'src/media.css': '.a { color: red; }\n@media (min-width: 600px) {\n  .a { color: blue; }\n}\n', 'src/distinct.css': '.a { color: red; }\n.b { color: blue; }\n.c { margin: 0; }\n', 'src/descendant.css': '.a > .b { color: red; }\n.c { color: blue; }\n.a .b { margin: 0; }\n' },
  });
});

test('an empty stylesheet block is reported, and one holding only a comment is not', async (t) => {
  await assertFlags(t, {
    fires: { 'src/empty.css': '.a { color: red; }\n.b {}\n' },
    quiet: { 'src/comment.css': '.a { color: red; }\n.b { /* filled by the theme */ }\n' },
  });
});

test('a shorthand set after one of its longhands in the same block is reported', async (t) => {
  const block = (first, second) => `.a {\n  ${first}\n  ${second}\n}\n`;
  await assertFlags(t, {
    fires: {
      'src/margin.css': block('margin-top: 4px;', 'margin: 0;'),
      'src/padding.css': block('padding-left: 4px;', 'padding: 0;'),
      'src/border.css': block('border-color: red;', 'border: 0;'),
      'src/background.css': block('background-color: red;', 'background: none;'),
      'src/font.css': block('font-size: 12px;', 'font: inherit;'),
    },
    quiet: { 'src/after.css': block('margin: 0;', 'margin-top: 4px;'), 'src/other.css': block('padding-left: 4px;', 'margin: 0;') },
  });
});

test('the stylesheet checks look only at what the change added', async (t) => {
  const old = '.a {\n  color: red;\n  margin: 0;\n  color: blue;\n}\n.b {}\n.a { padding: 0; }\n';
  const list = await found(t, { 'src/old.css': `${old}.c { color: green; }\n` }, { before: { 'src/old.css': old } });
  assert.deepEqual(list.filter((f) => f.file === 'src/old.css'), []);
});

// ---------------------------------------------------------------------------------------------------------------------------- G-33

const jsCopy = (name, indent = '  ') => `export function ${name}(items, rates, coupon) {\n${[
  'const total = items.reduce((sum, item) => sum + item.price * item.count, 0);',
  'const tax = Math.round(total * rates.tax * 100) / 100;',
  'const shipping = total > rates.free ? 0 : rates.shipping;',
  'const discount = coupon ? Math.min(coupon.amount, total) : 0;',
  'const grand = total + tax + shipping - discount;',
  'return { total, tax, shipping, discount, grand };',
].map((l) => indent + l).join('\n')}\n}\n`;
const methodCopy = (name) => `export class Cart {\n${jsCopy(name, '    ').replace('export function ', '  ').replace(/\n}\n$/, '\n  }\n')}}\n`;
const fiveLines = (name) => jsCopy(name).replace('  const grand = total + tax + shipping - discount;\n', '').replace('discount, grand }', 'discount }');
const pyCopy = (name) => `def ${name}(items, rates, coupon):\n${[
  'total = sum(item.price * item.count for item in items)',
  'tax = round(total * rates.tax * 100) / 100',
  'shipping = 0 if total > rates.free else rates.shipping',
  'discount = min(coupon.amount, total) if coupon else 0',
  'grand = total + tax + shipping - discount',
  'return {"total": total, "tax": tax, "shipping": shipping, "grand": grand}',
].map((l) => `    ${l}`).join('\n')}\n`;
const csCopy = (name) => cs(`    public decimal ${name}(Cart cart, Rates rates) {\n${[
  'var total = cart.Items.Sum(item => item.Price * item.Count);',
  'var tax = Math.Round(total * rates.Tax * 100) / 100;',
  'var shipping = total > rates.Free ? 0 : rates.Shipping;',
  'var discount = cart.Coupon != null ? Math.Min(cart.Coupon.Amount, total) : 0;',
  'var grand = total + tax + shipping - discount;',
  'return grand + total * rates.Margin - discount * rates.Rebate;',
].map((l) => `      ${l}`).join('\n')}\n    }`).replace('class Job', `class ${name}Job`);

test('repeated-short-copy fires when a change makes an exact six-line copy occur in three places, in each language family', async (t) => {
  const js = { 'src/a.js': jsCopy('priceA'), 'src/b.js': methodCopy('priceB'), 'src/c.ts': jsCopy('priceC') };
  const py = { 'pkg/a.py': pyCopy('price_a'), 'pkg/b.py': pyCopy('price_b'), 'pkg/c.py': pyCopy('price_c') };
  const csharp = { 'src/A.cs': csCopy('PriceA'), 'src/B.cs': csCopy('PriceB'), 'src/C.cs': csCopy('PriceC') };
  for (const copies of [js, py, csharp]) {
    const files = filesWith(await found(t, copies), 'repeated-short-copy');
    assert.ok(files.length > 0 && files.every((f) => f in copies), Object.keys(copies).join(', '));
  }
});

test('repeated-short-copy fires on the third copy a change adds, and not on two, on five lines, or on a near copy', async (t) => {
  const two = { 'src/a.js': jsCopy('priceA'), 'src/b.js': jsCopy('priceB') };
  assert.deepEqual(filesWith(await found(t, { 'src/c.js': jsCopy('priceC') }, { before: two }), 'repeated-short-copy'), ['src/c.js']);
  assert.deepEqual(of(await found(t, two), 'repeated-short-copy'), [], 'two copies');
  const five = { 'src/a.js': fiveLines('priceA'), 'src/b.js': fiveLines('priceB'), 'src/c.js': fiveLines('priceC') };
  assert.deepEqual(of(await found(t, five), 'repeated-short-copy'), [], 'five lines');
  const near = { ...two, 'src/c.js': jsCopy('priceC').replace('rates.tax', 'rates.vat') };
  assert.deepEqual(of(await found(t, near), 'repeated-short-copy'), [], 'not the exact text');
});

test('repeated-short-copy leaves alone copies that were already three, and copies in tests', async (t) => {
  const three = { 'src/a.js': jsCopy('priceA'), 'src/b.js': jsCopy('priceB'), 'src/c.js': jsCopy('priceC') };
  assert.deepEqual(of(await found(t, { 'src/a.js': `${jsCopy('priceA')}export const version = 2;\n` }, { before: three }), 'repeated-short-copy'), []);
  const tests = { 'tests/a.test.js': jsCopy('priceA'), 'tests/b.test.js': jsCopy('priceB'), 'tests/c.test.js': jsCopy('priceC') };
  assert.deepEqual(of(await found(t, tests), 'repeated-short-copy'), []);
});

// ---------------------------------------------------------------------------------------------------------------------------- G-34

test('trivial-comment fires on a comment directly above an added function that only repeats its name, in every language', async (t) => {
  const js = (comment) => `${comment}\nexport function getUserName(user) {\n  return user.name;\n}\n`;
  await assertFires(t, 'trivial-comment', {
    fires: {
      'src/same.js': js('// get user name'),
      'src/close.js': js('// gets users names'),
      'src/past-half.js': js('// get the user name now'),
      'src/same.ts': js('// get user name'),
      'src/same.tsx': js('// get user name'),
      'pkg/same.py': '# get user name\ndef get_user_name(user):\n    return user.name\n',
      'src/Same.cs': cs('    // get user name\n    public string GetUserName(User user) { return user.Name; }'),
    },
    quiet: {
      'src/half.js': js('// get the user now'),
      'src/far.js': js('// getting username'),
      'src/why.js': js('// Read from the cache first: the profile service is slow and rate limited.'),
      'src/gap.js': '// get user name\n\nexport function getUserName(user) {\n  return user.name;\n}\n',
      'pkg/why.py': '# The profile service is slow, so this reads the cache first.\ndef get_user_name(user):\n    return user.name\n',
      'src/Why.cs': cs('    // The profile service is slow, so this reads the cache first.\n    public string GetUserName(User user) { return user.Name; }'),
    },
  });
});

test('trivial-comment leaves alone a function the change did not add', async (t) => {
  const old = '// get user name\nexport function getUserName(user) {\n  return user.name;\n}\n';
  assert.deepEqual(of(await found(t, { 'src/old.js': `${old}export const version = 2;\n` }, { before: { 'src/old.js': old } }), 'trivial-comment'), []);
});

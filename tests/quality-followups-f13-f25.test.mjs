// The 2026-12 code quality research's follow-ups F-13 to F-25, apart from F-19 and those the audit of 2026-12-17 removed (F-15, F-16,
// F-17, F-23, F-24 and F-25), each a gate check under the rule name the research gives it, computed as benchmarks/quality/records/follow-ups-2026-12.md says. Fail or advice is settled later, so a finding is looked
// for in both lists. The limits are the record's start values at the default level; their per-level values come later.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { qualityGate } from '../scripts/lib/quality/gate.mjs';
import { limitsFor } from '../scripts/lib/quality/limits.mjs';
import { listFiles, snapshotTree } from '../scripts/lib/git-tree.mjs';
import { makeRepo, writeFiles } from './helpers.mjs';

const CLOCK = '2031-01-01T00:00:00Z';

// The gate's result on a repository whose first commit holds `start`, with the files in `remove` deleted and `change` written over it,
// at pr scope, in a project unless `mode` says otherwise.
async function runGate(t, change, start = { 'README.md': 'fixture\n' }, { mode = 'project', remove = [] } = {}) {
  const dir = makeRepo(t, start);
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
  for (const file of remove) fs.rmSync(path.join(dir, file));
  writeFiles(dir, change);
  const tree = snapshotTree(dir);
  return qualityGate(dir, { from: head, to: tree, limits: limitsFor('pr'), mode, scope: 'pr', now: CLOCK, repoFiles: listFiles(dir, tree), forbid: [] });
}

async function findingsOf(t, change, start, options) {
  const result = await runGate(t, change, start, options);
  assert.deepEqual(result.unanalyzed, [], 'every fixture parses');
  return [...result.violations, ...result.warnings];
}

const byRule = (list, rule) => list.filter((f) => f.rule === rule);

// Each file in `fires` gives the rule at least once, and no file in `quiet` gives it.
async function expectFiles(t, rule, { fires = {}, quiet = {}, start }) {
  const list = await findingsOf(t, { ...fires, ...quiet }, start);
  const files = [...new Set(byRule(list, rule).map((f) => f.file))].sort();
  assert.deepEqual(files, Object.keys(fires).sort(), rule);
}

// Whether a change gives the rule at all, for a rule whose finding may sit in any file of the change.
const gives = async (t, rule, change, start) => byRule(await findingsOf(t, change, start), rule).length > 0;

const inNamespace = (body) => `namespace App {\n${body}\n}\n`;

// ------------------------------------------------------------------------------------------------------ F-13 base-names-derived

const jsFamily = (made) => `export class Shape {\n  static make() {\n    return new ${made}();\n  }\n}\nexport class Circle extends Shape {\n  area() {\n    return 1;\n  }\n}\nexport class Other {\n  area() {\n    return 2;\n  }\n}\n`;
const pyFamily = (named) => `class Shape:\n    def is_round(self):\n        return isinstance(self, ${named})\n\n\nclass Circle(Shape):\n    def area(self):\n        return 1\n\n\nclass Other:\n    def area(self):\n        return 2\n`;
const csFamily = (made) => inNamespace(`  public class Shape {\n    public static object Make() {\n      return new ${made}();\n    }\n  }\n  public class Circle : Shape {\n  }\n  public class Other {\n  }`);

test('base-names-derived fires on a base class whose body names one of its own subclasses, in JS, TS, Python and C#', async (t) => {
  await expectFiles(t, 'base-names-derived', {
    fires: { 'src/derived.js': jsFamily('Circle'), 'src/derived.ts': jsFamily('Circle'), 'pkg/derived.py': pyFamily('Circle'), 'src/Derived.cs': csFamily('Circle') },
    quiet: { 'src/other.js': jsFamily('Other'), 'src/other.ts': jsFamily('Other'), 'pkg/other.py': pyFamily('Other'), 'src/Other.cs': csFamily('Other') },
  });
});

// ----------------------------------------------------------------------------------------------------------- F-14 export-growth

const LETTERS = 'abcdefgh';
const jsExports = (n) => Array.from({ length: n }, (_, i) => `export function ${LETTERS[i]}(x) {\n  return x + ${i};\n}\n`).join('');
const pyNames = (n, prefix = '') => Array.from({ length: n }, (_, i) => `def ${prefix}${LETTERS[i]}(x):\n    return x + ${i}\n`).join('\n\n');
const csMembers = (n) => Array.from({ length: n }, (_, i) => `    public int ${LETTERS[i].toUpperCase()}(int x) {\n      return x + ${i};\n    }\n`).join('');
const csClass = (name, n) => `  public class ${name} {\n${csMembers(n)}  }\n`;

// Every file of a change as it was before: there, and holding only a comment, so what the change wrote into it is growth. A file the
// change creates is not held to export-growth (the audit of 2026-12-17).
const existing = (...groups) => Object.fromEntries(groups.flatMap((g) => Object.keys(g)).map((file) => [file, file.endsWith('.py') ? '# module\n' : '// module\n']));

test('export-growth fires past 5 exported or public names added to one module or class, and not at 5, 1 or none', async (t) => {
  const fires = { 'src/six.js': jsExports(6), 'src/six.ts': jsExports(6), 'pkg/six.py': pyNames(6), 'src/Six.cs': inNamespace(csClass('Six', 6)) };
  const quiet = {
    'src/five.js': jsExports(5),
    'src/one.ts': jsExports(1),
    'src/none.js': 'function hidden(x) {\n  return x;\n}\n\nhidden(1);\n',
    'pkg/five.py': pyNames(5),
    'pkg/private.py': pyNames(6, '_'),
    'src/Five.cs': inNamespace(csClass('Five', 5)),
    'src/Split.cs': inNamespace(csClass('Left', 3) + csClass('Right', 3)),
  };
  await expectFiles(t, 'export-growth', { fires, quiet, start: existing(fires, quiet) });
});

test('export-growth counts only the names the change added, not those the module already had', async (t) => {
  const start = { 'src/grown.js': jsExports(6), 'pkg/grown.py': pyNames(6) };
  const change = { 'src/grown.js': jsExports(7), 'pkg/grown.py': pyNames(7) };
  assert.equal(await gives(t, 'export-growth', change, start), false);
});

// ------------------------------------------------------------------------------------------------------ F-18 query-name-writes

const jsQuery = (name, body) => `export class Users {\n  ${name}(id) {\n${body}\n    return id;\n  }\n}\n`;
const pyQuery = (name, body) => `class Users:\n    def ${name}(self, key):\n${body}\n        return key\n`;
const csQuery = (name, body) => inNamespace(`  public class Users {\n    private int seen;\n    public int ${name}(int id) {\n${body}\n      return id;\n    }\n  }`);

test('query-name-writes fires on a function named get, is, has or find whose body writes state, in JS, TS, Python and C#', async (t) => {
  await expectFiles(t, 'query-name-writes', {
    fires: {
      'src/field.js': jsQuery('getUser', '    this.last = id;'),
      'src/module.js': 'let last = 0;\n\nexport function isLast(id) {\n  last = id;\n  return last;\n}\n',
      'src/delete.js': 'export function hasKey(map, key) {\n  delete map[key];\n  return true;\n}\n',
      'src/writer.js': 'export function findUser(list, id) {\n  list.push(id);\n  return id;\n}\n',
      'src/field.ts': jsQuery('getUser', '    this.last = id;'),
      'pkg/field.py': pyQuery('get_user', '        self.last = key'),
      'pkg/writer.py': 'def find_user(users, key):\n    users.remove(key)\n    return key\n',
      'src/Field.cs': csQuery('GetUser', '      this.seen = id;'),
    },
    quiet: {
      'src/reads.js': jsQuery('getUser', '    this.read(id);'),
      'src/named.js': jsQuery('loadUser', '    this.last = id;'),
      'src/word.js': jsQuery('issue', '    this.last = id;'),
      'src/local.js': 'export function getList(id) {\n  const out = [];\n  out.push(id);\n  return out;\n}\n',
      'pkg/reads.py': pyQuery('get_user', '        self.read(key)'),
      'pkg/named.py': pyQuery('load_user', '        self.last = key'),
      'src/Reads.cs': csQuery('GetUser', '      this.Read(id);'),
      'src/Named.cs': csQuery('Remember', '      this.seen = id;'),
    },
  });
});

// ---------------------------------------------------------------------------------------------------------- F-20 sleep-in-test

const jsTest = (wait) => `import { test } from 'node:test';\n\ntest('waits', async () => {\n  ${wait}\n});\n`;
const pyTest = (wait) => `import asyncio\nimport time\n\n\nasync def test_waits():\n    ${wait}\n`;
const csTest = (wait) => inNamespace(`  public class WaitTests {\n    public async System.Threading.Tasks.Task Waits() {\n      ${wait}\n    }\n  }`);
const TIMEOUT = 'await new Promise((done) => setTimeout(done, 100));';

test('sleep-in-test fires on a sleep or timer wait with a literal delay in a test, in JS, TS, Python and C#', async (t) => {
  await expectFiles(t, 'sleep-in-test', {
    fires: {
      'tests/timeout.test.js': jsTest(TIMEOUT),
      'tests/sleep.test.ts': jsTest('await sleep(50);'),
      'tests/test_time.py': pyTest('time.sleep(1)'),
      'tests/test_asyncio.py': pyTest('await asyncio.sleep(0.5)'),
      'tests/DelayTests.cs': csTest('await System.Threading.Tasks.Task.Delay(100);'),
      'tests/SleepTests.cs': csTest('System.Threading.Thread.Sleep(100);'),
    },
    quiet: {
      'src/timeout.js': `export async function pause() {\n  ${TIMEOUT}\n}\n`,
      'tests/variable.test.js': jsTest('await new Promise((done) => setTimeout(done, delay));'),
      'pkg/pause.py': 'import time\n\n\ndef pause():\n    time.sleep(1)\n',
      'tests/test_variable.py': pyTest('time.sleep(delay)'),
      'src/Pause.cs': inNamespace('  public static class Pause {\n    public static void Now() {\n      System.Threading.Thread.Sleep(100);\n    }\n  }'),
    },
  });
});

// --------------------------------------------------------------------------------------------------- F-21 numbered-sibling-name

const jsPair = (first, second) => `export function pick(list) {\n  const ${first} = list[0];\n  const ${second} = list[1];\n  return [${first}, ${second}];\n}\n`;
const pyPair = (first, second) => `def pick(items):\n    ${first} = items[0]\n    ${second} = items[1]\n    return [${first}, ${second}]\n`;
const csPair = (first, second) => inNamespace(`  public static class Pick {\n    public static int[] Of(int[] xs) {\n      var ${first} = xs[0];\n      var ${second} = xs[1];\n      return new[] { ${first}, ${second} };\n    }\n  }`);

test('numbered-sibling-name fires on name2, nameNew, nameCopy or nameTmp beside name, and on parameters that differ by a digit', async (t) => {
  await expectFiles(t, 'numbered-sibling-name', {
    fires: {
      'src/digit.js': jsPair('user', 'user2'),
      'src/new.js': jsPair('user', 'userNew'),
      'src/copy.js': jsPair('user', 'userCopy'),
      'src/tmp.ts': jsPair('user', 'userTmp'),
      'src/params.js': 'export function merge(list1, list2) {\n  return list1.concat(list2);\n}\n',
      'pkg/digit.py': pyPair('user', 'user2'),
      'pkg/params.py': 'def merge(list1, list2):\n    return list1 + list2\n',
      'src/Digit.cs': csPair('user', 'user2'),
    },
    quiet: {
      'src/plural.js': jsPair('user', 'users'),
      'src/alone.ts': jsPair('first', 'user2'),
      'src/apart.js': 'export function a(list) {\n  const user = list[0];\n  return user;\n}\n\nexport function b(list) {\n  const user2 = list[1];\n  return user2;\n}\n',
      'tests/pick.test.js': jsPair('user', 'user2'),
      'pkg/plural.py': pyPair('user', 'users'),
      'src/Plural.cs': csPair('user', 'users'),
    },
  });
});

// ----------------------------------------------------------------------------------------------------------- F-22 bare-error

const jsThrow = (error) => `export function fail() {\n  throw new ${error};\n}\n`;
const pyRaise = (error) => `def fail():\n    raise ${error}\n`;

test('bare-error fires on a throw of a built-in error with no arguments, or a raise of the plain Exception class, in JS, TS and Python', async (t) => {
  await expectFiles(t, 'bare-error', {
    fires: { 'src/bare.js': jsThrow('Error()'), 'src/type.js': jsThrow('TypeError()'), 'src/bare.ts': jsThrow('Error()'), 'pkg/bare.py': pyRaise('Exception'), 'pkg/called.py': pyRaise("Exception('boom')") },
    quiet: { 'src/message.js': jsThrow("Error('boom')"), 'src/message.ts': jsThrow("Error('boom')"), 'src/custom.js': jsThrow('NotFoundError()'), 'pkg/specific.py': pyRaise("ValueError('boom')"), 'pkg/plain.py': pyRaise('ValueError') },
  });
});

// --------------------------------------------------------------------------------------------- only what the change added or touched

test('the single-file follow-ups say nothing of old code the change left alone', async (t) => {
  const start = {
    'src/throw.js': jsThrow('Error()'),
    'src/pick.js': jsPair('user', 'user2'),
    'src/query.js': jsQuery('getUser', '    this.last = id;'),
    'tests/wait.test.js': jsTest(TIMEOUT),
  };
  const more = '\nexport function later(a) {\n  return a + 1;\n}\n';
  const change = Object.fromEntries(Object.entries(start).map(([file, text]) => [file, text + more]));
  const rules = ['bare-error', 'numbered-sibling-name', 'query-name-writes', 'sleep-in-test'];
  const list = await findingsOf(t, change, start);
  assert.deepEqual(list.filter((f) => rules.includes(f.rule)), []);
});

// ---------------------------------------------------------------------------- a deeply nested file elsewhere in the repository

// The gate reads other files of the repository to find a base class or an import cycle. One nested deeper than its walks can follow
// must not stop the gate from running on a change that only refers to it.
const DEEP = 20000;

test('a deeply nested JavaScript base class the change did not touch does not stop the gate', async (t) => {
  const start = { 'src/base.js': `export class Base {\n  m() {\n    return ${'['.repeat(DEEP)}${']'.repeat(DEEP)};\n  }\n}\n` };
  const change = { 'src/kid.js': "import { Base } from './base.js';\n\nexport class Kid extends Base {\n  m() {\n    return 1;\n  }\n}\n" };
  const result = await runGate(t, change, start);
  assert.equal(typeof result.ok, 'boolean');
  assert.deepEqual(result.unanalyzed.filter((u) => u.file === 'src/kid.js'), []);
});

test('a deeply nested Python module the change did not touch does not stop the gate', async (t) => {
  const start = { 'pkg/__init__.py': '', 'pkg/deep.py': `import os\nx = ${'['.repeat(DEEP)}${']'.repeat(DEEP)}\n` };
  const change = { 'pkg/use.py': 'from pkg import deep\n\n\ndef show():\n    return deep.x\n' };
  const result = await runGate(t, change, start);
  assert.equal(typeof result.ok, 'boolean');
  assert.deepEqual(result.unanalyzed.filter((u) => u.file === 'pkg/use.py'), []);
});

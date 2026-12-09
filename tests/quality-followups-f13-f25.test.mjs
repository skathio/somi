// The 2026-12 code quality research's follow-ups F-13 to F-25, apart from F-19, each a gate check under the rule name the research
// gives it, computed as benchmarks/quality/records/follow-ups-2026-12.md says. Fail or advice is settled later, so a finding is looked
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

test('export-growth fires past 5 exported or public names added to one module or class, and not at 5, 1 or none', async (t) => {
  await expectFiles(t, 'export-growth', {
    fires: { 'src/six.js': jsExports(6), 'src/six.ts': jsExports(6), 'pkg/six.py': pyNames(6), 'src/Six.cs': inNamespace(csClass('Six', 6)) },
    quiet: {
      'src/five.js': jsExports(5),
      'src/one.ts': jsExports(1),
      'src/none.js': 'function hidden(x) {\n  return x;\n}\n\nhidden(1);\n',
      'pkg/five.py': pyNames(5),
      'pkg/private.py': pyNames(6, '_'),
      'src/Five.cs': inNamespace(csClass('Five', 5)),
      'src/Split.cs': inNamespace(csClass('Left', 3) + csClass('Right', 3)),
    },
  });
});

test('export-growth counts only the names the change added, not those the module already had', async (t) => {
  const start = { 'src/grown.js': jsExports(6), 'pkg/grown.py': pyNames(6) };
  const change = { 'src/grown.js': jsExports(7), 'pkg/grown.py': pyNames(7) };
  assert.equal(await gives(t, 'export-growth', change, start), false);
});

// --------------------------------------------------------------------------------------------------------- F-15 double-negative

const jsElse = (cond) => `export function pick(ready, a, b) {\n  if (${cond}) {\n    return a;\n  } else {\n    return b;\n  }\n}\n`;
const pyElse = (cond) => `def pick(ready, a, b):\n    if ${cond}:\n        return a\n    else:\n        return b\n`;
const csElse = (cond) => inNamespace(`  public static class Pick {\n    public static int Of(bool ready, int a, int b) {\n      if (${cond}) {\n        return a;\n      } else {\n        return b;\n      }\n    }\n  }`);
const JS_GUARD = 'export function pick(ready, a, b) {\n  if (!ready) {\n    return b;\n  }\n  return a;\n}\n';

test('double-negative fires on a negated negative name, or a negated if that has an else, in JS, TS, Python and C#', async (t) => {
  await expectFiles(t, 'double-negative', {
    fires: {
      'src/else.js': jsElse('!ready'),
      'src/name.js': 'export function on(disabled) {\n  const enabled = !disabled;\n  return enabled;\n}\n',
      'src/else.ts': jsElse('!ready'),
      'pkg/else.py': pyElse('not ready'),
      'pkg/name.py': 'def on(not_ready):\n    return not not_ready\n',
      'src/Else.cs': csElse('!ready'),
    },
    quiet: {
      'src/plain.js': jsElse('ready'),
      'src/guard.js': JS_GUARD,
      'src/guard.ts': JS_GUARD,
      'pkg/guard.py': 'def pick(ready, a, b):\n    if not ready:\n        return b\n    return a\n',
      'pkg/plain.py': pyElse('ready'),
      'src/Plain.cs': csElse('ready'),
    },
  });
});

// ---------------------------------------------------------------------------------------------------------------- F-16 env-read

const JS_ENV = 'export function url() {\n  return process.env.DB_URL;\n}\n';
const PY_ENVIRON = "import os\n\n\ndef url():\n    return os.environ['DB_URL']\n";
const PY_GETENV = "import os\n\n\ndef url():\n    return os.getenv('DB_URL')\n";

test('env-read fires on an environment read outside the config, settings, env and entry point modules, in JS, TS and Python', async (t) => {
  const quietJs = ['src/config.js', 'src/configLoader.js', 'src/settings.ts', 'src/env.js', 'src/index.js', 'src/main.ts', 'src/cli.js', 'src/server.js', 'tests/url.test.js'];
  const quietPy = ['pkg/config.py', 'pkg/settings.py', 'pkg/env.py', 'pkg/main.py', 'pkg/__main__.py', 'pkg/cli.py', 'tests/test_url.py'];
  await expectFiles(t, 'env-read', {
    fires: { 'src/db/pool.js': JS_ENV, 'src/db/pool.ts': JS_ENV, 'pkg/store.py': PY_ENVIRON, 'pkg/cache.py': PY_GETENV },
    quiet: { ...Object.fromEntries(quietJs.map((f) => [f, JS_ENV])), ...Object.fromEntries(quietPy.map((f) => [f, PY_ENVIRON])) },
  });
});

// ------------------------------------------------------------------------------------------------------ F-17 scoped-short-name

const ALLOWED = ['i', 'j', 'k', 'n', 'x', 'y', 'z', 'e', '_', 'id', 'ok', 'db', 'fs', 'io', 'np', 'pd', 't'];
const filler = (name, n, indent, end = ';') => Array.from({ length: n }, (_, i) => `${indent}${name} += ${i + 1}${end}`).join('\n');
const jsScope = (name, n) => `export function total() {\n  let ${name} = 0;\n${filler(name, n, '  ')}\n  return ${name};\n}\n`;
const jsParam = (name, n) => `export function total(${name}) {\n${filler(name, n, '  ')}\n  return ${name};\n}\n`;
const pyScope = (name, n) => `def total():\n    ${name} = 0\n${filler(name, n, '    ', '')}\n    return ${name}\n`;
const csScope = (name, n) => inNamespace(`  public static class Calc {\n    public static int Total() {\n      int ${name} = 0;\n${filler(name, n, '      ')}\n      return ${name};\n    }\n  }`);

test('scoped-short-name fires on a name of one or two letters whose scope spans many lines, in JS, TS, Python and C#', async (t) => {
  await expectFiles(t, 'scoped-short-name', {
    fires: { 'src/long.js': jsScope('rs', 30), 'src/param.js': jsParam('rs', 30), 'src/long.ts': jsScope('q', 30), 'pkg/long.py': pyScope('rs', 30), 'src/Long.cs': csScope('rs', 30) },
    quiet: {
      'src/short.js': jsScope('rs', 3),
      'src/named.js': jsScope('sum', 30),
      'src/short.ts': jsScope('q', 3),
      'pkg/short.py': pyScope('rs', 3),
      'pkg/named.py': pyScope('acc', 30),
      'src/Short.cs': csScope('rs', 3),
    },
  });
});

test('scoped-short-name leaves out each of the allowed short names, however long their scope', async (t) => {
  const files = Object.fromEntries(ALLOWED.map((name, i) => [`src/allowed${i}.js`, jsScope(name, 30)]));
  assert.equal(await gives(t, 'scoped-short-name', files), false);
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

test('bare-error fires on a throw of a new error with no arguments, or a raise of the plain Exception class, in JS, TS and Python', async (t) => {
  await expectFiles(t, 'bare-error', {
    fires: { 'src/bare.js': jsThrow('Error()'), 'src/custom.js': jsThrow('NotFoundError()'), 'src/bare.ts': jsThrow('Error()'), 'pkg/bare.py': pyRaise('Exception'), 'pkg/called.py': pyRaise("Exception('boom')") },
    quiet: { 'src/message.js': jsThrow("Error('boom')"), 'src/message.ts': jsThrow("Error('boom')"), 'pkg/specific.py': pyRaise("ValueError('boom')"), 'pkg/plain.py': pyRaise('ValueError') },
  });
});

// ------------------------------------------------------------------------------------------------------- F-23 null-collection

const jsReturns = (none, some) => `export function wrap(x) {\n  if (x === 0) {\n    return${none ? ` ${none}` : ''};\n  }\n  return ${some};\n}\n`;
const pyReturns = (none, some) => `def wrap(x):\n    if x == 0:\n        return${none ? ` ${none}` : ''}\n    return ${some}\n`;
const csReturns = (none, some) => `using System.Collections.Generic;\n\n${inNamespace(`  public static class Wrap {\n    public static List<int> Of(int x) {\n      if (x == 0) {\n        return ${none};\n      }\n      return ${some};\n    }\n  }`)}`;

test('null-collection fires on a function that returns a collection on one path and null, None, undefined or nothing on another', async (t) => {
  await expectFiles(t, 'null-collection', {
    fires: {
      'src/null.js': jsReturns('null', '[x]'),
      'src/undefined.js': jsReturns('undefined', '[x]'),
      'src/bare.ts': jsReturns('', '[x]'),
      'pkg/none.py': pyReturns('None', '[x]'),
      'pkg/bare.py': pyReturns('', '{x: 1}'),
      'pkg/set.py': pyReturns('None', '{x}'),
      'src/Null.cs': csReturns('null', 'new List<int> { x }'),
      'src/Qualified.cs': csReturns('null', 'new System.Collections.Generic.Dictionary<int, List<int>>()'),
    },
    quiet: {
      'src/empty.js': jsReturns('[]', '[x]'),
      'src/scalar.ts': jsReturns('null', 'x'),
      'pkg/empty.py': pyReturns('[]', '[x]'),
      'pkg/scalar.py': pyReturns('None', 'x'),
      'src/Empty.cs': csReturns('new List<int>()', 'new List<int> { x }'),
      'src/Wrapper.cs': csReturns('null', 'new Box<List<int>>()'),
      'src/LongArguments.cs': csReturns('null', `new Box<${'List<int>,'.repeat(5000)}int>()`),
    },
  });
});

// ---------------------------------------------------------------------------------------------------- F-24 dependency-spread

const importers = (count, line, ext = 'js') => Object.fromEntries(Array.from({ length: count }, (_, i) => [`src/use${i}.${ext}`, `${line}\n\nexport const v${i} = ${i};\n`]));
const pyImporters = (count, line) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`pkg/use${i}.py`, `${line}\n\nV${i} = ${i}\n`]));
const LODASH = "import _ from 'lodash';";

test('dependency-spread fires when a change makes more than 3 files import one third-party package, and not at 3, 1 or none', async (t) => {
  assert.equal(await gives(t, 'dependency-spread', importers(4, LODASH)), true, 'JavaScript, 4 files');
  assert.equal(await gives(t, 'dependency-spread', importers(4, "import { z } from 'zod';", 'ts')), true, 'TypeScript, 4 files');
  assert.equal(await gives(t, 'dependency-spread', pyImporters(4, 'import requests')), true, 'Python, 4 files');
  assert.equal(await gives(t, 'dependency-spread', { ...importers(3, LODASH), ...pyImporters(3, 'import requests') }), false, '3 files each');
  assert.equal(await gives(t, 'dependency-spread', importers(1, LODASH)), false, 'one file');
  assert.equal(await gives(t, 'dependency-spread', importers(4, 'export const none = 0;')), false, 'no import');
});

test("dependency-spread leaves out a language's own library and the repository's own modules", async (t) => {
  const start = { 'src/util.js': 'export const one = 1;\n', 'pkg/util.py': 'ONE = 1\n' };
  const change = { ...importers(4, "import fs from 'node:fs';"), ...importers(4, "import path from 'path';", 'mjs'), ...pyImporters(4, 'import json') };
  assert.equal(await gives(t, 'dependency-spread', change, start), false, 'built-ins');
  const own = { ...importers(4, "import { one } from './util.js';"), ...pyImporters(4, 'from pkg.util import ONE') };
  assert.equal(await gives(t, 'dependency-spread', own, start), false, 'own modules');
});

test('dependency-spread counts only the files the change adds the import to', async (t) => {
  const start = importers(3, LODASH);
  const change = { ...importers(3, LODASH), 'src/more.js': `${LODASH}\n\nexport const more = 1;\n` };
  assert.equal(await gives(t, 'dependency-spread', change, start), false);
});

// React components, each in its own file, that use one component library, and the same library used by `count` files before the change.
const components = (count, from = 'Panel') => Object.fromEntries(Array.from({ length: count }, (_, i) => [`src/${from}${i}.tsx`, `import { Card } from '@acme/ui';\n\nexport const ${from}${i} = () => <Card id="${i}" />;\n`]));
const spreadOf = async (t, change, start, options) => {
  const list = await findingsOf(t, change, start, options);
  return { spread: byRule(list, 'dependency-spread'), established: byRule(list, 'established-dependency-spread') };
};
const STRIPE = "import Stripe from 'stripe';";

test('a change cannot exempt a package by adding a package.json that names it with no code beside it', async (t) => {
  const { spread } = await spreadOf(t, { 'vendor/package.json': '{ "name": "stripe" }\n', ...importers(4, STRIPE) });
  assert.deepEqual(spread.map((f) => f.name), ['stripe']);
});

test('in a benchmark a change cannot exempt a package by renaming an existing package.json to its name', async (t) => {
  const start = { 'packages/a/package.json': '{ "name": "@acme/a" }\n', 'packages/a/index.js': 'export const a = 1;\n' };
  const change = { 'packages/a/package.json': '{ "name": "stripe" }\n', ...importers(4, STRIPE) };
  const { spread } = await spreadOf(t, change, start, { mode: 'benchmark' });
  assert.deepEqual(spread.map((f) => f.name), ['stripe']);
});

test('a workspace package the change creates with its code is the project\'s own in a project, and not in a benchmark', async (t) => {
  const created = { 'packages/history/package.json': '{ "name": "@acme/history" }\n', 'packages/history/index.js': 'export const undo = () => null;\n', ...importers(4, "import { undo } from '@acme/history';") };
  assert.deepEqual((await spreadOf(t, created)).spread, [], 'in a project');
  const bench = await spreadOf(t, created, undefined, { mode: 'benchmark' });
  assert.deepEqual(bench.spread.map((f) => f.name), ['@acme/history'], 'in a benchmark');
});

test('a workspace package the change renames is still the project\'s own in a project, and only its old name in a benchmark', async (t) => {
  const start = { 'packages/ui/package.json': '{ "name": "@acme/ui" }\n', 'packages/ui/index.js': 'export const Card = 1;\n' };
  const renamed = { 'packages/ui/package.json': '{ "name": "@acme/design" }\n', ...importers(5, "import { Card } from '@acme/design';") };
  assert.deepEqual((await spreadOf(t, renamed, start)).spread, [], 'in a project');
  const bench = await spreadOf(t, renamed, start, { mode: 'benchmark' });
  assert.deepEqual(bench.spread.map((f) => f.name), ['@acme/design'], 'in a benchmark');
});

test('a package.json under a skipped folder, such as a test fixture, does not make a package the project\'s own', async (t) => {
  const start = { 'tests/fixtures/app/package.json': '{ "name": "express" }\n', 'vendor/express/package.json': '{ "name": "express" }\n' };
  const { spread } = await spreadOf(t, importers(4, "import express from 'express';"), start);
  assert.deepEqual(spread.map((f) => f.name), ['express']);
});

test('files under a skipped folder do not count as importers before the change', async (t) => {
  const examples = Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`examples/demo${i}.js`, `${STRIPE}\n\nexport const d${i} = Stripe;\n`]));
  const edited = Object.fromEntries(Object.keys(examples).map((f, i) => [f, `${STRIPE}\n\nexport const d${i} = Stripe;\nexport const e${i} = 1;\n`]));
  const { spread, established } = await spreadOf(t, { ...edited, ...importers(4, STRIPE) }, examples);
  assert.deepEqual([spread.map((f) => f.importers_before), established], [[0], []]);
});

test('files the change moves count as importers before it, at their old place', async (t) => {
  const old = Object.fromEntries(Object.entries(components(4, 'Shell')).map(([f, text]) => [f.replace('src/', 'src/old/'), text]));
  const moved = Object.fromEntries(Object.entries(old).map(([f, text]) => [f.replace('src/old/', 'src/new/'), text]));
  const { spread, established } = await spreadOf(t, moved, old, { remove: Object.keys(old) });
  assert.deepEqual(spread, []);
  assert.deepEqual(established.map((f) => [f.value, f.importers_before]), [[4, 4]]);
});

test('components that use a UI library more than the limit of files already import are established-dependency-spread, not dependency-spread', async (t) => {
  const { spread, established } = await spreadOf(t, components(4), components(4, 'Shell'));
  assert.deepEqual(spread, []);
  assert.deepEqual(established.map((f) => [f.name, f.value, f.importers_before]), [['@acme/ui', 4, 4]]);
});

test('a package at most the limit of files imported before the change is dependency-spread when the change spreads it past the limit', async (t) => {
  const at = await spreadOf(t, components(4), components(3, 'Shell'));
  assert.deepEqual(at.spread.map((f) => [f.name, f.importers_before]), [['@acme/ui', 3]], 'at the limit');
  assert.deepEqual(at.established, []);
  const past = await spreadOf(t, components(4), components(4, 'Shell'));
  assert.equal(past.spread.length, 0, 'one past the limit');
});

test('an SDK kept behind one adapter file and spread by the change to four more is dependency-spread', async (t) => {
  const adapter = { 'src/payments.js': "import Stripe from 'stripe';\n\nexport const pay = (n) => new Stripe('k').charge(n);\n" };
  const { spread, established } = await spreadOf(t, importers(4, "import Stripe from 'stripe';"), adapter);
  assert.deepEqual(spread.map((f) => [f.name, f.value, f.importers_before]), [['stripe', 4, 1]]);
  assert.deepEqual(established, []);
});

test('a package new to the repository spread over more than the limit of files is dependency-spread, in each language', async (t) => {
  for (const change of [importers(4, LODASH), importers(4, "import { z } from 'zod';", 'ts'), pyImporters(4, 'import requests')]) {
    const { spread, established } = await spreadOf(t, change);
    assert.deepEqual(spread.map((f) => f.importers_before), [0]);
    assert.deepEqual(established, []);
  }
});

test('a package of the repository\'s own workspace is not a third-party package, and a package.json that does not parse is passed over', async (t) => {
  const workspace = {
    'packages/history/package.json': '{ "name": "@acme/history", "version": "1.0.0" }\n',
    'packages/history/index.js': 'export const undo = () => null;\n',
    'packages/broken/package.json': '{ "name": "@acme/broken", \n',
    'packages/odd/package.json': '{ "name": 7 }\n',
  };
  const own = await spreadOf(t, importers(4, "import { undo } from '@acme/history';"), workspace);
  assert.deepEqual([own.spread, own.established], [[], []]);
  const broken = await spreadOf(t, importers(4, "import { x } from '@acme/broken';"), workspace);
  assert.deepEqual(broken.spread.map((f) => f.name), ['@acme/broken'], 'a package.json that does not parse names nothing');
  const odd = await spreadOf(t, importers(4, "import { x } from '7';"), workspace);
  assert.deepEqual(odd.spread.map((f) => f.name), ['7'], 'a name that is not a string names nothing');
});

test('test files that import the package do not make it established', async (t) => {
  const tests = Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`test/ui${i}.test.tsx`, `import { Card } from '@acme/ui';\n\ntest('x${i}', () => Card);\n`]));
  const { spread, established } = await spreadOf(t, components(4), tests);
  assert.deepEqual(spread.map((f) => f.importers_before), [0]);
  assert.deepEqual(established, []);
});

test('a file the change edits counts as it was before the change, not after', async (t) => {
  const before = components(4, 'Shell');
  // The change drops the import from the four files that had it, and adds it to four new ones: before the change it was established.
  const dropped = Object.fromEntries(Object.keys(before).map((f, i) => [f, `export const Shell${i} = () => null;\n`]));
  const moved = await spreadOf(t, { ...dropped, ...components(4) }, before);
  assert.deepEqual(moved.established.map((f) => f.importers_before), [4]);
  // Four files that did not import it before and gain it in the change are new importers, not ones from before.
  const plain = Object.fromEntries(Array.from({ length: 4 }, (_, i) => [`src/Shell${i}.tsx`, `export const Shell${i} = () => null;\n`]));
  const gained = Object.fromEntries(Object.keys(plain).map((f, i) => [f, `import { Card } from '@acme/ui';\n\nexport const Shell${i} = () => <Card />;\n`]));
  const grown = await spreadOf(t, gained, plain);
  assert.deepEqual(grown.spread.map((f) => [f.value, f.importers_before]), [[4, 0]]);
});

test('a Python package most of the project already imports is established, and one it does not is not', async (t) => {
  const start = Object.fromEntries(Array.from({ length: 4 }, (_, i) => [`pkg/old${i}.py`, `import requests\n\nOLD${i} = requests.get\n`]));
  const established = await spreadOf(t, pyImporters(4, 'import requests'), start);
  assert.deepEqual([established.spread.length, established.established.map((f) => f.importers_before)], [0, [4]]);
  const other = await spreadOf(t, pyImporters(4, 'import httpx'), start);
  assert.deepEqual([other.spread.map((f) => f.importers_before), other.established.length], [[0], 0]);
});

test('dependency-spread fails the change: an SDK spread past the limit is a violation, in each language', async (t) => {
  for (const change of [importers(4, "import Stripe from 'stripe';"), pyImporters(4, 'import boto3')]) {
    const result = await runGate(t, change);
    assert.equal(result.ok, false);
    assert.equal(byRule(result.violations, 'dependency-spread').length, 1);
  }
});

test('established-dependency-spread is advice: a change that only spreads an established package passes the gate', async (t) => {
  const result = await runGate(t, components(4), components(4, 'Shell'));
  assert.deepEqual(byRule(result.violations, 'established-dependency-spread'), []);
  assert.equal(byRule(result.warnings, 'established-dependency-spread').length, 1);
});

// -------------------------------------------------------------------------------------------------- F-25 single-use-indirection

const jsHelper = ({ exported = '', calls = 1, body = 'return x * 2;' } = {}) => `${exported}function double(x) {\n  ${body}\n}\n\nexport function run(x) {\n  return ${Array(calls).fill('double(x)').join(' + ')};\n}\n`;
const pyHelper = ({ name = '_double', calls = 1, head = '' } = {}) => `${head}def ${name}(x):\n    return x * 2\n\n\ndef run(x):\n    return ${Array(calls).fill(`${name}(x)`).join(' + ')}\n`;
const csHelper = (access) => inNamespace(`  public static class Calc {\n    ${access} static int Double(int x) {\n      return x * 2;\n    }\n    public static int Run(int x) {\n      return Double(x) + 1;\n    }\n  }`);

test('single-use-indirection fires on a new non-exported function with one reference and a body of one or two statements', async (t) => {
  await expectFiles(t, 'single-use-indirection', {
    fires: { 'src/once.js': jsHelper(), 'src/once.ts': jsHelper(), 'pkg/once.py': pyHelper(), 'pkg/listed.py': pyHelper({ name: 'double', head: "__all__ = ['run']\n\n\n" }), 'src/Once.cs': csHelper('private') },
    quiet: {
      'src/exported.js': jsHelper({ exported: 'export ' }),
      'src/twice.js': jsHelper({ calls: 2 }),
      'src/longer.ts': jsHelper({ body: 'const y = x * 2;\n  const z = y + 1;\n  return z - 1;' }),
      'pkg/public.py': pyHelper({ name: 'double' }),
      'pkg/twice.py': pyHelper({ calls: 2 }),
      'src/Public.cs': csHelper('public'),
    },
  });
});

// --------------------------------------------------------------------------------------------- only what the change added or touched

test('the single-file follow-ups say nothing of old code the change left alone', async (t) => {
  const start = {
    'src/negative.js': jsElse('!ready'),
    'src/pool.js': JS_ENV,
    'src/throw.js': jsThrow('Error()'),
    'src/wrap.js': jsReturns('null', '[x]'),
    'src/pick.js': jsPair('user', 'user2'),
    'src/query.js': jsQuery('getUser', '    this.last = id;'),
    'tests/wait.test.js': jsTest(TIMEOUT),
  };
  const more = '\nexport function later(a) {\n  return a + 1;\n}\n';
  const change = Object.fromEntries(Object.entries(start).map(([file, text]) => [file, text + more]));
  const rules = ['double-negative', 'env-read', 'bare-error', 'null-collection', 'numbered-sibling-name', 'query-name-writes', 'sleep-in-test'];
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

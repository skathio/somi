// The 2026-12 code quality research's follow-ups: a record that gives each of F-01 to F-25 the seven candidate fields, and the gate
// checks for F-01 to F-12 under the rule names the research gives them, apart from those the audit of 2026-12-17 removed (F-02, F-03,
// F-06, F-07, F-10, F-11 and F-12). A finding is looked for in both lists.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { qualityGate } from '../scripts/lib/quality/gate.mjs';
import { limitsFor, resolveForbidden } from '../scripts/lib/quality/limits.mjs';
import { listFiles, snapshotTree } from '../scripts/lib/git-tree.mjs';
import { REPO, makeRepo, writeFiles } from './helpers.mjs';

const NOW = '2031-01-01T00:00:00Z';

// A repository whose first commit holds `before`, with `after` written over it and the gate run on the difference at pr scope.
async function gateOn(t, after, { before = { 'README.md': 'fixture\n' }, forbid = [] } = {}) {
  const dir = makeRepo(t, before);
  const from = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
  writeFiles(dir, after);
  const to = snapshotTree(dir);
  const result = await qualityGate(dir, { from, to, limits: limitsFor('pr'), mode: 'project', scope: 'pr', now: NOW, repoFiles: listFiles(dir, to), forbid });
  assert.deepEqual(result.unanalyzed, [], 'every fixture parses');
  return result;
}

const found = async (t, after, options) => { const r = await gateOn(t, after, options); return [...r.violations, ...r.warnings]; };
const of = (list, rules) => list.filter((f) => [rules].flat().includes(f.rule));
const filesWith = (list, rules) => [...new Set(of(list, rules).map((f) => f.file))].sort();

// Each file in `fires` gives the rule at least once, and no file in `quiet` gives it.
async function assertFires(t, rules, { fires = {}, quiet = {}, before, forbid }) {
  const list = await found(t, { ...fires, ...quiet }, { before, forbid });
  assert.deepEqual(filesWith(list, rules), Object.keys(fires).sort(), String(rules));
}

// For a rule whose finding may sit in more than one file of a change: whether the change gives it at all.
const firesOn = async (t, rule, after, options) => of(await found(t, after, options), rule).length > 0;

const cs = (body) => `namespace App {\n${body}\n}\n`;

// ------------------------------------------------------------------------------------------------------------------- the record

const RECORDS = path.join(REPO, 'benchmarks/quality/records');
const FOLLOW_UPS = Array.from({ length: 25 }, (_, i) => `F-${String(i + 1).padStart(2, '0')}`);
const FIELDS = { definition: /definition/i, source: /source/i, languages: /language/i, computation: /comput/i, calibration: /calibration/i, 'false positives': /false positive/i, 'sits beside': /beside/i };
const mentions = (text, id) => new RegExp(`\\b${id}\\b`).test(text);

// The text the record gives one follow-up: from a heading that names it to the next heading of its level or higher, or else its table
// row read with the table's header.
function entryOf(lines, id) {
  const at = lines.findIndex((l) => /^#+\s/.test(l) && mentions(l, id));
  if (at >= 0) {
    const level = /^#+/.exec(lines[at])[0].length;
    const end = lines.findIndex((l, i) => i > at && /^#+\s/.test(l) && /^#+/.exec(l)[0].length <= level);
    return lines.slice(at, end < 0 ? lines.length : end).join('\n');
  }
  const row = lines.findIndex((l) => l.startsWith('|') && l.split('|').some((cell) => cell.trim().replace(/`/g, '') === id));
  if (row < 0) return null;
  let head = row;
  while (head > 0 && lines[head - 1].startsWith('|')) head -= 1;
  return `${lines[head]}\n${lines[row]}`;
}

test('a record in benchmarks/quality/records fills in all seven candidate fields for each of F-01 to F-25', () => {
  const texts = fs.readdirSync(RECORDS).filter((f) => f.endsWith('.md')).map((f) => fs.readFileSync(path.join(RECORDS, f), 'utf8'));
  const record = texts.find((text) => FOLLOW_UPS.every((id) => mentions(text, id)));
  assert.ok(record, 'one record names every follow-up from F-01 to F-25');
  const lines = record.split('\n');
  for (const id of FOLLOW_UPS) {
    const entry = entryOf(lines, id);
    assert.ok(entry, `${id} has an entry of its own`);
    for (const [name, pattern] of Object.entries(FIELDS)) assert.match(entry, pattern, `${id} gives its ${name}`);
    assert.doesNotMatch(entry, /not stated/i, `${id} leaves no field "Not stated"`);
  }
});

// ---------------------------------------------------------------------------------------------------------- F-01 degenerate-override

const jsPair = (base, child) => `export class Base {\n  save(x) {\n${base}\n  }\n}\nexport class Child extends Base {\n  save(x) {\n${child}\n  }\n}\n`;
const pyPair = (base, child) => `class Base:\n    def save(self, x):\n${base}\n\n\nclass Child(Base):\n    def save(self, x):\n${child}\n`;
const csPair = (base, child) => cs(`  public class Store {\n    public virtual int Save(int x) {\n${base}\n    }\n  }\n  public class Child : Store {\n    public override int Save(int x) {\n${child}\n    }\n  }`);
const JS_WORKS = '    return x + 1;';
const JS_THROWS = "    throw new Error('read only');";
const PY_WORKS = '        return x + 1';
const PY_THROWS = "        raise NotImplementedError('read only')";
const CS_WORKS = '      return x + 1;';
const CS_THROWS = '      throw new System.NotSupportedException();';

test('degenerate-override fires on an added override that is empty or only throws while the base method works, in JS, TS, Python and C#', async (t) => {
  await assertFires(t, 'degenerate-override', {
    fires: {
      'src/throws.js': jsPair(JS_WORKS, JS_THROWS),
      'src/empty.js': jsPair(JS_WORKS, ''),
      'src/throws.ts': jsPair(JS_WORKS, JS_THROWS),
      'pkg/throws.py': pyPair(PY_WORKS, PY_THROWS),
      'pkg/empty.py': pyPair(PY_WORKS, '        pass'),
      'src/Throws.cs': csPair(CS_WORKS, CS_THROWS),
    },
    quiet: {
      'src/works.js': jsPair(JS_WORKS, '    return super.save(x) * 2;'),
      'src/no-op.js': jsPair(JS_WORKS, '    // A read-only store keeps nothing: saving is a no-op on purpose.'),
      'pkg/no-op.py': pyPair(PY_WORKS, '        # A read-only store keeps nothing: saving is a no-op on purpose.\n        pass'),
      'src/abstract.js': jsPair(JS_THROWS, JS_THROWS),
      'src/works.ts': jsPair(JS_WORKS, '    return x * 2;'),
      'pkg/works.py': pyPair(PY_WORKS, '        return super().save(x) * 2'),
      'pkg/abstract.py': pyPair(PY_THROWS, PY_THROWS),
      'src/Works.cs': csPair(CS_WORKS, '      return base.Save(x) * 2;'),
      'src/Abstract.cs': csPair(CS_THROWS, CS_THROWS),
    },
  });
});

// -------------------------------------------------------------------------------------------------------- F-04 contract-changed

const jsApi = (names) => names.map((n) => `export function ${n}(id) {\n  return id;\n}\n`).join('');
const pyApi = (names) => names.map((n) => `def ${n}(key):\n    return key\n`).join('\n\n');

test('contract-changed fires when an exported name is removed while an untouched importer remains, in JavaScript', async (t) => {
  const before = { 'src/api.js': jsApi(['load', 'save']), 'src/use.js': "import { load } from './api.js';\n\nexport const first = () => load(1);\n" };
  assert.equal(await firesOn(t, 'contract-changed', { 'src/api.js': jsApi(['save']) }, { before }), true, 'an imported name removed');
  assert.equal(await firesOn(t, 'contract-changed', { 'src/api.js': jsApi(['load']) }, { before }), false, 'a name nothing imports removed');
  const moved = { 'src/api.js': jsApi(['save']), 'src/use.js': "import { save } from './api.js';\n\nexport const first = () => save(1);\n" };
  assert.equal(await firesOn(t, 'contract-changed', moved, { before }), false, 'the importer changed with it');
});

test('contract-changed fires when an exported name is removed while an untouched importer remains, in Python', async (t) => {
  const before = { 'pkg/api.py': pyApi(['load', 'save']), 'pkg/use.py': 'from pkg.api import load\n\n\ndef first():\n    return load(1)\n' };
  assert.equal(await firesOn(t, 'contract-changed', { 'pkg/api.py': pyApi(['save']) }, { before }), true, 'an imported name removed');
  assert.equal(await firesOn(t, 'contract-changed', { 'pkg/api.py': pyApi(['load']) }, { before }), false, 'a name nothing imports removed');
  const moved = { 'pkg/api.py': pyApi(['save']), 'pkg/use.py': 'from pkg.api import save\n\n\ndef first():\n    return save(1)\n' };
  assert.equal(await firesOn(t, 'contract-changed', moved, { before }), false, 'the importer changed with it');
});

test('a name the module still offers is not removed: re-exported or star-exported in JavaScript, decorated or imported in Python', async (t) => {
  const jsBefore = { 'src/api.js': jsApi(['load', 'save']), 'src/use.js': "import { load } from './api.js';\n\nexport const first = () => load(1);\n" };
  const reexported = { 'src/api.js': `${jsApi(['save'])}export { load } from './load.js';\n`, 'src/load.js': jsApi(['load']) };
  assert.equal(await firesOn(t, 'contract-changed', reexported, { before: jsBefore }), false, 'export { load } from');
  const starred = { 'src/api.js': `${jsApi(['save'])}export * from './load.js';\n`, 'src/load.js': jsApi(['load']) };
  assert.equal(await firesOn(t, 'contract-changed', starred, { before: jsBefore }), false, 'export * from');
  const pyBefore = { 'pkg/api.py': pyApi(['load', 'save']), 'pkg/use.py': 'from pkg.api import load\n\n\ndef first():\n    return load(1)\n' };
  const decorated = { 'pkg/api.py': `import functools\n\n\n@functools.cache\n${pyApi(['load'])}\n\n${pyApi(['save'])}` };
  assert.equal(await firesOn(t, 'contract-changed', decorated, { before: pyBefore }), false, 'decorated');
  const imported = { 'pkg/api.py': `from pkg.loading import load\n\n\n${pyApi(['save'])}`, 'pkg/loading.py': pyApi(['load']) };
  assert.equal(await firesOn(t, 'contract-changed', imported, { before: pyBefore }), false, 'imported into the module');
});

// ---------------------------------------------------------------------------------------------------------- F-05 override-arity

const jsArity = (params) => `export class Base {\n  run(a, b) {\n    return a + b;\n  }\n}\nexport class Child extends Base {\n  run(${params}) {\n    return a;\n  }\n}\n`;
const pyArity = (params) => `class Base:\n    def run(self, a, b):\n        return a + b\n\n\nclass Child(Base):\n    def run(self, ${params}):\n        return a\n`;

test('override-arity fires on an override that adds a required parameter, in Python and JavaScript, or drops one, in Python', async (t) => {
  await assertFires(t, 'override-arity', {
    fires: { 'src/adds.js': jsArity('a, b, c'), 'pkg/drops.py': pyArity('a'), 'pkg/adds.py': pyArity('a, b, c') },
    quiet: {
      'src/drops.js': jsArity('a'),
      'src/same.js': jsArity('a, b'),
      'src/optional.js': jsArity('a, b, c = 0'),
      'src/other.js': 'export class Base {\n  run(a, b) {\n    return a + b;\n  }\n}\nexport class Child extends Base {\n  walk(a) {\n    return a;\n  }\n}\n',
      'pkg/same.py': pyArity('a, b'),
      'pkg/optional.py': pyArity('a, b, c=None'),
    },
  });
});

// ------------------------------------------------------------------------------------------- F-08 module-state, shared-mutable-state

const STATE = ['module-state', 'shared-mutable-state'];
const PY_GLOBAL = 'count = 0\n\n\ndef bump():\n    global count\n    count += 1\n    return count\n';
const JS_STATE = 'let count = 0;\n\nexport function bump() {\n  count += 1;\n  return count;\n}\n';
const CS_STATE = cs('  public class Counter {\n    private static int count;\n    public static int Bump() {\n      count += 1;\n      return count;\n    }\n  }');

test('module-state fires on added module-level state a function writes, in Python, JS, TS and C#', async (t) => {
  await assertFires(t, STATE, {
    fires: { 'pkg/state.py': PY_GLOBAL, 'src/state.js': JS_STATE, 'src/state.ts': JS_STATE, 'src/State.cs': CS_STATE },
    quiet: {
      'pkg/constant.py': 'LIMIT = 10\n\n\ndef read():\n    return LIMIT\n',
      'pkg/local.py': 'count = 0\n\n\ndef reset():\n    count = 1\n    return count\n',
      'src/constant.js': 'const limit = 10;\n\nexport function next(n) {\n  let total = n;\n  total += limit;\n  return total;\n}\n',
      'src/Readonly.cs': cs('  public class Limits {\n    private static readonly int Max = 3;\n    private int seen;\n    public int Next() {\n      seen += 1;\n      return seen + Max;\n    }\n  }'),
    },
  });
});

// ------------------------------------------------------------------------------------------- F-09 forbid_imports for Python and C#

test('a folder quality.forbid_imports names fails a new Python or C# import across that line, and allows one from another folder', async (t) => {
  const { forbid } = resolveForbidden({ project: { quality: { forbid_imports: [{ from: 'src/ui/', to: 'src/db/' }, { from: 'src/Ui/', to: 'src/Db/' }] } } });
  const before = {
    'src/db/store.py': 'def load():\n    return 1\n',
    'src/Db/Store.cs': 'namespace App.Db {\n  public static class Store {\n    public static int Load() {\n      return 1;\n    }\n  }\n}\n',
  };
  const py = 'from src.db.store import load\n\n\ndef show():\n    return load()\n';
  const csView = (ns, name) => `using App.Db;\n\nnamespace App.${ns} {\n  public static class ${name} {\n    public static int Show() {\n      return Store.Load();\n    }\n  }\n}\n`;
  await assertFires(t, 'forbidden-import', {
    before,
    forbid,
    fires: { 'src/ui/view.py': py, 'src/Ui/View.cs': csView('Ui', 'View') },
    quiet: { 'src/api/page.py': py, 'src/Api/Page.cs': csView('Api', 'Page') },
  });
});

// --------------------------------------------------------------------------------------------- only what the change added or touched

test('module-state and degenerate-override say nothing of old code the change left alone', async (t) => {
  const more = 'export function other() {\n  return 1;\n}\n';
  const before = { 'src/state.js': JS_STATE, 'src/throws.js': jsPair(JS_WORKS, JS_THROWS) };
  const after = Object.fromEntries(Object.entries(before).map(([file, text]) => [file, text + more]));
  assert.deepEqual(of(await found(t, after, { before }), [...STATE, 'degenerate-override']), []);
});

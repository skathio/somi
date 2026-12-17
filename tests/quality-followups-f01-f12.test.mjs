// The 2026-12 code quality research's follow-ups: a record that gives each of F-01 to F-25 the seven candidate fields, the gate checks
// for F-01 to F-12 under the rule names the research gives them, and the three checks 5.4.0 left out: class cohesion (LCOM4) and flag
// arguments for JavaScript, TypeScript and Python, and dependency direction as F-12 io-import-added. Fail or advice is settled later,
// so a finding is looked for in both lists. Where the research names no rule for a check, the test asks only that the gate reports
// something on the line that holds it, and nothing on that line where it should not.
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

// For a check the research gives no rule name: each file in `fires` has a finding on line `line`, and each file in `quiet` has none.
// unused-export is left out: every fixture's names are new and nothing imports them, which says nothing of the check under test.
async function assertFlags(t, { line, fires = {}, quiet = {} }) {
  const list = (await found(t, { ...fires, ...quiet })).filter((f) => f.rule !== 'unused-export');
  const flagged = Object.keys({ ...fires, ...quiet }).filter((file) => list.some((f) => f.file === file && f.line === line)).sort();
  assert.deepEqual(flagged, Object.keys(fires).sort());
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

// --------------------------------------------------------------------------------------------------------- F-02 interface-widened

const tsStore = (extraMember, extraMethod) => `export interface Store {\n  get(id: string): string;\n${extraMember}}\nexport class Mem implements Store {\n  get(id: string): string {\n    return id;\n  }\n${extraMethod}}\n`;
const pyStore = (extraMember, extraMethod) => `from abc import ABC, abstractmethod\n\n\nclass Store(ABC):\n    @abstractmethod\n    def get(self, key):\n        ...\n${extraMember}\n\nclass Mem(Store):\n    def get(self, key):\n        return key\n${extraMethod}`;
const csStore = (extraMember, extraMethod) => cs(`  public interface IStore {\n    string Get(string id);\n${extraMember}  }\n  public class Mem : IStore {\n    public string Get(string id) {\n      return id;\n    }\n${extraMethod}  }`);
const PY_PUT = '\n    @abstractmethod\n    def put(self, key):\n        ...\n';

test('interface-widened fires when a change adds a member to an existing interface and stubs it, or adds it as optional, in TS, Python and C#', async (t) => {
  const ts = { stubbed: tsStore('  put(id: string): void;\n', "  put(id: string): void {\n    throw new Error('not implemented');\n  }\n"), empty: tsStore('  put(id: string): void;\n', '  put(id: string): void {\n  }\n'), optional: tsStore('  put?(id: string): void;\n', ''), real: tsStore('  put(id: string): string;\n', '  put(id: string): string {\n    return id + id;\n  }\n') };
  const before = { 'src/stubbed.ts': tsStore('', ''), 'src/empty.ts': tsStore('', ''), 'src/optional.ts': tsStore('', ''), 'src/real.ts': tsStore('', ''), 'pkg/stubbed.py': pyStore('', ''), 'pkg/real.py': pyStore('', ''), 'src/Stubbed.cs': csStore('', ''), 'src/Real.cs': csStore('', '') };
  await assertFires(t, 'interface-widened', {
    before,
    fires: {
      'src/stubbed.ts': ts.stubbed,
      'src/empty.ts': ts.empty,
      'src/optional.ts': ts.optional,
      'pkg/stubbed.py': pyStore(PY_PUT, '\n    def put(self, key):\n        raise NotImplementedError\n'),
      'src/Stubbed.cs': csStore('    void Put(string id);\n', '    public void Put(string id) {\n      throw new System.NotImplementedException();\n    }\n'),
    },
    quiet: {
      'src/real.ts': ts.real,
      'src/fresh.ts': 'export interface Fresh {\n  get(id: string): string;\n  put?(id: string): void;\n}\n',
      'pkg/real.py': pyStore(PY_PUT, '\n    def put(self, key):\n        return [key]\n'),
      'src/Real.cs': csStore('    string Put(string id);\n', '    public string Put(string id) {\n      return id + id;\n    }\n'),
    },
  });
});

// ----------------------------------------------------------------------------------------------------- F-03 speculative-interface

const tsShape = (n) => `export interface Shape {\n  area(): number;\n}\n${Array.from({ length: n }, (_, i) => `export class S${i} implements Shape {\n  area(): number {\n    return ${i + 1};\n  }\n}\n`).join('')}`;
const tsBase = (n) => `export abstract class Base {\n  abstract area(): number;\n}\n${Array.from({ length: n }, (_, i) => `export class S${i} extends Base {\n  area(): number {\n    return ${i + 1};\n  }\n}\n`).join('')}`;
const pyShape = (n) => `from abc import ABC, abstractmethod\n\n\nclass Shape(ABC):\n    @abstractmethod\n    def area(self):\n        ...\n${Array.from({ length: n }, (_, i) => `\n\nclass S${i}(Shape):\n    def area(self):\n        return ${i + 1}\n`).join('')}`;

test('speculative-interface fires on an added interface or abstract class with none or one implementer, and not with two, in TS and Python', async (t) => {
  await assertFires(t, 'speculative-interface', {
    fires: { 'src/none.ts': tsShape(0), 'src/one.ts': tsShape(1), 'src/abstractOne.ts': tsBase(1), 'pkg/none.py': pyShape(0), 'pkg/one.py': pyShape(1) },
    quiet: { 'src/two.ts': tsShape(2), 'src/abstractTwo.ts': tsBase(2), 'pkg/two.py': pyShape(2) },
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

// ------------------------------------------------------------------------------------------------------- F-06 concrete-override

const tsOverride = (base) => `${base}\nexport class Child extends Base {\n  run(): number {\n    return 2;\n  }\n}\n`;
const pyOverride = (base) => `${base}\n\nclass Child(Base):\n    def run(self):\n        return 2\n`;
const csOverride = (base) => cs(`${base}\n  public class Child : Base {\n    public override int Run() {\n      return 2;\n    }\n  }`);

test('concrete-override fires when a change overrides an implemented method of the repository, in TS, Python and C#', async (t) => {
  await assertFires(t, 'concrete-override', {
    fires: {
      'src/concrete.ts': tsOverride('export class Base {\n  run(): number {\n    return 1;\n  }\n}'),
      'pkg/concrete.py': pyOverride('class Base:\n    def run(self):\n        return 1\n'),
      'src/Concrete.cs': csOverride('  public class Base {\n    public virtual int Run() {\n      return 1;\n    }\n  }'),
    },
    quiet: {
      'src/abstract.ts': tsOverride('export abstract class Base {\n  abstract run(): number;\n}'),
      'src/outside.ts': "export class Oops extends Error {\n  toString(): string {\n    return 'oops';\n  }\n}\n",
      'pkg/abstract.py': pyOverride('from abc import ABC, abstractmethod\n\n\nclass Base(ABC):\n    @abstractmethod\n    def run(self):\n        ...\n'),
      'pkg/outside.py': "class Oops(Exception):\n    def __str__(self):\n        return 'oops'\n",
      'src/Abstract.cs': csOverride('  public abstract class Base {\n    public abstract int Run();\n  }'),
    },
  });
});

// ----------------------------------------------------------------------------------------------------- F-07 repeated-type-switch

const jsSwitch = (name, subject) => `export function ${name}(s) {\n  switch (${subject}) {\n    case 'circle':\n      return 1;\n    case 'square':\n      return 2;\n    default:\n      return 0;\n  }\n}\n`;
const pyChain = (name) => `def ${name}(s):\n    if isinstance(s, Circle):\n        return 1\n    elif isinstance(s, Square):\n        return 2\n    return 0\n`;
const csSwitch = (name) => `    public static int ${name}(object s) {\n      switch (s) {\n        case Circle c:\n          return 1;\n        case Square q:\n          return 2;\n        default:\n          return 0;\n      }\n    }\n`;
const csShapes = (...names) => cs(`  public static class Shapes {\n${names.map(csSwitch).join('')}  }`);

test('repeated-type-switch fires on the same type switch in more than one function, and not in one, in JS, TS, Python and C#', async (t) => {
  await assertFires(t, 'repeated-type-switch', {
    fires: {
      'src/two.js': jsSwitch('area', 's.kind') + jsSwitch('label', 's.kind'),
      'src/two.ts': jsSwitch('area', 's.kind') + jsSwitch('label', 's.kind'),
      'pkg/two.py': `${pyChain('area')}\n\n${pyChain('label')}`,
      'src/Two.cs': csShapes('Area', 'Label'),
    },
    quiet: {
      'src/one.js': jsSwitch('area', 's.kind'),
      'src/apart.js': jsSwitch('area', 's.kind') + jsSwitch('label', 's.size'),
      'src/one.ts': jsSwitch('area', 's.kind'),
      'pkg/one.py': pyChain('area'),
      'src/One.cs': csShapes('Area'),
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

// ----------------------------------------------------------------------------------------------------- F-10 shared-code-changed

const fmt = (name, body) => `export function ${name}(x) {\n  return ${body};\n}\n`;
const user = (name) => `import { ${name} } from '../shared/${name}.js';\n\nexport const show = (x) => ${name}(x);\n`;

test('shared-code-changed fires when a change edits an export imported from two or more top-level areas, in JS and TS', async (t) => {
  const before = { 'shared/format.js': fmt('format', 'String(x)'), 'shared/pad.ts': fmt('pad', 'String(x)'), 'web/page.js': user('format'), 'cli/main.js': user('format'), 'web/a.ts': user('pad'), 'cli/b.ts': user('pad') };
  assert.equal(await firesOn(t, 'shared-code-changed', { 'shared/format.js': fmt('format', 'String(x).trim()') }, { before }), true, 'JavaScript, two areas');
  assert.equal(await firesOn(t, 'shared-code-changed', { 'shared/pad.ts': fmt('pad', 'String(x).trim()') }, { before }), true, 'TypeScript, two areas');
});

test('shared-code-changed is quiet for an export imported from one area, or from none', async (t) => {
  const before = { 'shared/format.js': fmt('format', 'String(x)'), 'shared/none.js': fmt('none', 'String(x)'), 'web/page.js': user('format'), 'web/other.js': user('format') };
  const after = { 'shared/format.js': fmt('format', 'String(x).trim()'), 'shared/none.js': fmt('none', 'String(x).trim()') };
  assert.equal(await firesOn(t, 'shared-code-changed', after, { before }), false);
});

// ------------------------------------------------------------------------------------------------ F-11 unused-interface-surface

const FIELDS10 = ['host', 'port', 'user', 'secret', 'timeout', 'retries', 'tls', 'region', 'zone', 'label'];
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const tsConfig = (used) => `export interface Config {\n${FIELDS10.map((f) => `  ${f}: string;\n`).join('')}}\nexport function describe(config: Config): string {\n  return [${used.map((f) => `config.${f}`).join(', ')}].join(',');\n}\n`;
const csConfig = (used) => cs(`  public interface IConfig {\n${FIELDS10.map((f) => `    string ${cap(f)} { get; }\n`).join('')}  }\n  public static class Describe {\n    public static string Of(IConfig config) {\n      return string.Join(",", new[] { ${used.map((f) => `config.${cap(f)}`).join(', ')} });\n    }\n  }`);

test("unused-interface-surface fires on a function that uses a small share of its parameter's declared type, in TS and C#", async (t) => {
  await assertFires(t, 'unused-interface-surface', {
    fires: { 'src/one.ts': tsConfig(['host']), 'src/One.cs': csConfig(['host']) },
    quiet: { 'src/all.ts': tsConfig(FIELDS10), 'src/All.cs': csConfig(FIELDS10) },
  });
});

// ------------------------------------------------------------------------------- F-12 io-import-added, the dependency direction check

test('io-import-added fires when a module with no I/O import gains one, in JS, TS, Python and C#', async (t) => {
  const jsPure = "import path from 'node:path';\n\nexport const join = (a, b) => path.join(a, b);\n";
  const jsIo = (extra) => `import fs from 'node:fs';\n${extra}import path from 'node:path';\n\nexport const join = (a, b) => path.join(a, b);\nexport const read = (f) => fs.readFileSync(f, 'utf8');\n`;
  const pyPure = 'import json\n\n\ndef dump(x):\n    return json.dumps(x)\n';
  const pyIo = (extra) => `import json\nimport socket\n${extra}\n\ndef dump(x):\n    return json.dumps(x)\n\n\ndef host():\n    return socket.gethostname()\n`;
  const csFile = (usings) => `${usings}\nnamespace App {\n  public static class Names {\n    public static int Count(string[] xs) {\n      return xs.Count();\n    }\n  }\n}\n`;
  const before = { 'src/pure.js': jsPure, 'src/pure.ts': jsPure, 'src/had.js': jsIo(''), 'pkg/pure.py': pyPure, 'pkg/had.py': pyIo(''), 'src/Pure.cs': csFile('using System.Linq;\n'), 'src/Had.cs': csFile('using System.IO;\nusing System.Linq;\n') };
  await assertFires(t, 'io-import-added', {
    before,
    fires: { 'src/pure.js': jsIo(''), 'src/pure.ts': jsIo(''), 'pkg/pure.py': pyIo(''), 'src/Pure.cs': csFile('using System.IO;\nusing System.Linq;\n') },
    quiet: { 'src/had.js': jsIo("import http from 'node:http';\n"), 'pkg/had.py': pyIo('import subprocess'), 'src/Had.cs': csFile('using System.IO;\nusing System.Linq;\nusing System.Net.Http;\n') },
  });
});

// ----------------------------------------------------------------------------------------------------- class cohesion (LCOM4)

const jsReport = (heading) => `export class Report {\n  rows = [];\n  title = '';\n  addRow(r) {\n    this.rows.push(r);\n  }\n  count() {\n    return this.rows.length;\n  }\n  setTitle(t) {\n    this.title = t;\n  }\n  heading() {\n    return ${heading};\n  }\n}\n`;
const pyReport = (heading) => `class Report:\n    rows: list = []\n    title: str = ''\n\n    def add_row(self, r):\n        self.rows.append(r)\n\n    def count(self):\n        return len(self.rows)\n\n    def set_title(self, t):\n        self.title = t\n\n    def heading(self):\n        return ${heading}\n`;

test('class cohesion flags a class whose methods split into two groups by fields and calls, in JS, TS and Python', async (t) => {
  await assertFlags(t, {
    line: 1,
    fires: { 'src/split.js': jsReport('this.title.toUpperCase()'), 'src/split.ts': jsReport('this.title.toUpperCase()'), 'pkg/split.py': pyReport('self.title.upper()') },
    quiet: {
      'src/called.js': jsReport('this.title + this.count()'),
      'src/called.ts': jsReport('this.title + this.count()'),
      'pkg/called.py': pyReport('self.title + str(self.count())'),
      'src/single.js': 'export class Box {\n  value = 0;\n  get() {\n    return this.value;\n  }\n}\n',
      'pkg/single.py': 'class Box:\n    value = 0\n\n    def get(self):\n        return self.value\n',
    },
  });
});

// ------------------------------------------------------------------------------------------------------------- flag arguments

const JS_FLAG = "export function render(items, compact = false) {\n  if (compact) {\n    return items.join(',');\n  } else {\n    return items.join(';');\n  }\n}\n";
const TS_FLAG = "export function render(items: string[], compact: boolean): string {\n  if (compact) {\n    return items.join(',');\n  } else {\n    return items.join(';');\n  }\n}\n";
const PY_FLAG = "def render(items, compact: bool = False):\n    if compact:\n        return ','.join(items)\n    else:\n        return ';'.join(items)\n";

test('flag arguments flags a boolean parameter that only selects between two branches, in JS, TS and Python', async (t) => {
  await assertFlags(t, {
    line: 1,
    fires: {
      'src/flag.js': JS_FLAG,
      'src/ternary.js': "export function render(items, compact = false) {\n  return compact ? items.join(',') : items.join(';');\n}\n",
      'src/flag.ts': TS_FLAG,
      'pkg/flag.py': PY_FLAG,
    },
    quiet: {
      'src/kept.js': 'export function wrap(items, visible = false) {\n  return { items, visible };\n}\n',
      'src/also.js': "export function render(items, compact = false) {\n  const out = compact ? items.join(',') : items.join(';');\n  return { out, compact };\n}\n",
      'src/kept.ts': 'export function wrap(items: string[], visible: boolean) {\n  return { items, visible };\n}\n',
      'pkg/kept.py': "def wrap(items, visible: bool = False):\n    return {'items': items, 'visible': visible}\n",
    },
  });
});

// --------------------------------------------------------------------------------------------- only what the change added or touched

test('module-state, degenerate-override and flag arguments say nothing of old code the change left alone', async (t) => {
  const more = 'export function other() {\n  return 1;\n}\n';
  const before = { 'src/state.js': JS_STATE, 'src/flag.js': JS_FLAG, 'src/throws.js': jsPair(JS_WORKS, JS_THROWS) };
  const after = Object.fromEntries(Object.entries(before).map(([file, text]) => [file, text + more]));
  const list = await found(t, after, { before });
  assert.deepEqual(of(list, [...STATE, 'degenerate-override']), []);
  assert.deepEqual(list.filter((f) => f.line === 1 && f.file === 'src/flag.js'), [], 'the old flag argument');
});

// What a second check of the 5.5.0 quality work against its request found unmet, and is now built: a coverage report in a package's
// own folder is read, and the calibration record gives each check the share of what it checks that it flags at HEAD, counted in the
// check's own unit, with the history rows measured on the window that counts merges.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { report } from '../scripts/lib/quality/findings.mjs';
import { qualityGate } from '../scripts/lib/quality/gate.mjs';
import { limitsFor } from '../scripts/lib/quality/limits.mjs';
import { parseSource } from '../scripts/lib/quality/parse.mjs';
import { listFiles, snapshotTree } from '../scripts/lib/git-tree.mjs';
import { KINDS, UNITS, countedIn, unitOf, unitShare, unitsIn } from '../benchmarks/quality/check-units.mjs';
import { REPO, makeRepo, writeFiles } from './helpers.mjs';
import { auditMoved, auditRemoved } from './audit-record.mjs';

const CLOCK = '2031-01-01T00:00:00Z';
const head = (dir) => execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();

// The gate's result at pr scope for `change` written over the repository's last commit.
async function gateOn(dir, change) {
  const from = head(dir);
  writeFiles(dir, change);
  const tree = snapshotTree(dir);
  return qualityGate(dir, { from, to: tree, limits: limitsFor('pr'), mode: 'project', scope: 'pr', now: CLOCK, repoFiles: listFiles(dir, tree), forbid: [] });
}

const uncovered = (result) => [...result.violations, ...result.warnings].filter((f) => f.rule === 'uncovered-added-lines').map((f) => `${f.file}:${f.line}`).sort();

// ------------------------------------------------------------------------------------- a coverage report in a package's folder

// Lines 4 to 9 of each file are what the change adds.
const JS_START = 'export function base(a) {\n  return a + 1;\n}\n';
const JS_GROWN = `${JS_START}export function more(a) {\n  if (a) {\n    return 1;\n  }\n  return 0;\n}\n`;
const PY_START = 'def base(a):\n    return a + 1\n\n';
const PY_GROWN = `${PY_START}def more(a):\n    if a:\n        return 1\n    return 0\n`;
const lcov = (file, hits) => `TN:\nSF:${file}\n${Object.entries(hits).map(([line, n]) => `DA:${line},${n}`).join('\n')}\nend_of_record\n`;
const cobertura = (file, hits) => `<?xml version="1.0" ?>\n<coverage><packages><package name="app"><classes><class name="m" filename="${file}"><methods/><lines>${Object.entries(hits).map(([line, n]) => `<line number="${line}" hits="${n}"/>`).join('')}</lines></class></classes></package></packages></coverage>\n`;
const UNHIT_6 = { 1: 1, 2: 1, 4: 1, 5: 1, 6: 0, 8: 1 };
const IGNORED = '.somi\n';

test('uncovered-added-lines reads a package\'s own coverage/lcov.info, which names its files from the package folder', async (t) => {
  const dir = makeRepo(t, { 'packages/web/src/one.js': JS_START, '.gitignore': IGNORED });
  const result = await gateOn(dir, { 'packages/web/src/one.js': JS_GROWN, 'packages/web/coverage/lcov.info': lcov('src/one.js', UNHIT_6) });
  assert.deepEqual(uncovered(result), ['packages/web/src/one.js:6']);
});

test('uncovered-added-lines reads a package\'s own lcov.info and coverage.xml beside its code, in JavaScript and Python', async (t) => {
  const dir = makeRepo(t, { 'packages/web/src/one.js': JS_START, 'services/api/app/one.py': PY_START, '.gitignore': IGNORED });
  const result = await gateOn(dir, {
    'packages/web/src/one.js': JS_GROWN, 'packages/web/lcov.info': lcov('src/one.js', UNHIT_6),
    'services/api/app/one.py': PY_GROWN, 'services/api/coverage.xml': cobertura('app/one.py', { 1: 1, 2: 1, 4: 1, 5: 1, 6: 0, 7: 0 }),
  });
  assert.deepEqual(uncovered(result), ['packages/web/src/one.js:6', 'services/api/app/one.py:6', 'services/api/app/one.py:7']);
});

test('a package\'s report that names its files from the project root, or by absolute path, is read as it names them', async (t) => {
  const dir = makeRepo(t, { 'packages/web/src/one.js': JS_START, 'packages/web/src/two.js': JS_START, '.gitignore': IGNORED });
  const absolute = path.join(fs.realpathSync(dir), 'packages/web/src/two.js');
  const report = `${lcov('packages/web/src/one.js', UNHIT_6)}${lcov(absolute, { 4: 1, 5: 0, 6: 1, 8: 1 })}`;
  const result = await gateOn(dir, { 'packages/web/src/one.js': JS_GROWN, 'packages/web/src/two.js': JS_GROWN, 'packages/web/coverage/lcov.info': report });
  assert.deepEqual(uncovered(result), ['packages/web/src/one.js:6', 'packages/web/src/two.js:5']);
});

test('a package\'s report speaks for its own file, not for a file of the same name at the project root', async (t) => {
  const dir = makeRepo(t, { 'src/one.js': JS_START, 'packages/web/src/one.js': JS_START, '.gitignore': IGNORED });
  const result = await gateOn(dir, { 'src/one.js': JS_GROWN, 'packages/web/src/one.js': JS_GROWN, 'packages/web/coverage/lcov.info': lcov('src/one.js', UNHIT_6) });
  assert.deepEqual(uncovered(result), ['packages/web/src/one.js:6']);
});

test('a report in a folder that holds no changed file is not read, and with no report above a changed file the check is silent', async (t) => {
  const dir = makeRepo(t, { 'packages/web/src/one.js': JS_START, 'packages/other/coverage/lcov.info': lcov('packages/web/src/one.js', UNHIT_6), '.gitignore': IGNORED });
  const result = await gateOn(dir, { 'packages/web/src/one.js': JS_GROWN });
  assert.deepEqual(uncovered(result), []);
  assert.equal(JSON.stringify([...result.violations, ...result.warnings]).includes('lcov'), false, 'nothing mentions a report');
});

test('a package\'s report older than a file it covers is skipped with a warning that names it', async (t) => {
  const dir = makeRepo(t, { 'packages/web/src/one.js': JS_START, '.gitignore': IGNORED });
  writeFiles(dir, { 'packages/web/coverage/lcov.info': lcov('src/one.js', UNHIT_6) });
  const old = new Date('2020-01-01T00:00:00Z');
  fs.utimesSync(path.join(dir, 'packages/web/coverage/lcov.info'), old, old);
  const result = await gateOn(dir, { 'packages/web/src/one.js': JS_GROWN });
  assert.deepEqual(uncovered(result), []);
  assert.ok(result.warnings.some((w) => w.rule === 'check-skipped' && w.name === 'uncovered-added-lines' && w.file === 'packages/web/coverage/lcov.info'));
});

// ------------------------------------------------------------------------------------------------ what each check checks

const JS = `// one
// two

/* three */
export function getTotal(a) {
  try { return a.b; } catch (e) { throw new Error('x'); }
}
class Base { run() { return 1; } }
class Kid extends Base { #secret = 1; run() { return 2; } }
const pick = (a) => (a ? 1 : 2);
function early(a) {
  if (a) { return 1; } else if (a === 2) { return 3; }
  return 2;
}
`;
const PY = `# a comment
def test_adds(value=[]):
    total = 1
    try:
        return total
    except ValueError as err:
        raise RuntimeError('no') from err


class Base:
    def run(self):
        return 1


class Kid(Base):
    def run(self):
        return 2
`;
const CS = `namespace App {
  public interface IShape { int Area(); }
  public class Base { public virtual int Run() { return 1; } }
  public class Kid : Base {
    private int count;
    public override int Run() { int local = 1; try { return local; } catch (System.Exception ex) { throw; } }
    public int Other() { try { return 1; } catch { return Log(2); } }
    [Fact]
    public void Checks() { Assert.Equal(1, 1); }
  }
}
`;

// The units of each named kind in one source, as [first line, last line] ranges.
async function units(file, text, kinds) {
  const parsed = await parseSource(file, text);
  try { return Object.fromEntries(kinds.map((kind) => [kind, unitsIn(kind, parsed.tree, parsed.language)])); } finally { parsed.tree.delete(); }
}

test('the units of a JavaScript file: comment blocks, handlers, chains, classes and the methods that can override', async () => {
  const found = await units('a.js', JS, ['comment block', 'function with a comment above it', 'query-named function', 'catch clause', 'throw or raise in a handler', 'branch chain', 'conditional expression', 'class', 'class with a base class', 'base class with a subclass in its file', 'method that can override', 'private member']);
  assert.deepEqual(found, {
    'comment block': [[1, 2], [4, 4]], 'function with a comment above it': [[4, 7]], 'query-named function': [[5, 7]], 'catch clause': [[6, 6]],
    'throw or raise in a handler': [[6, 6]], 'branch chain': [[10, 10], [12, 12]], 'conditional expression': [[10, 10]],
    class: [[8, 8], [9, 9]], 'class with a base class': [[9, 9]], 'base class with a subclass in its file': [[8, 8]], 'method that can override': [[9, 9]], 'private member': [[9, 9]],
  });
});

test('the units of a Python file: test functions, default parameters, locals, handlers and overriding methods', async () => {
  const found = await units('a.py', PY, ['test function', 'function with a default parameter', 'local variable', 'catch clause', 'throw or raise', 'class', 'method that can override']);
  assert.deepEqual(found, {
    'test function': [[2, 7]], 'function with a default parameter': [[2, 7]], 'local variable': [[3, 3]], 'catch clause': [[6, 7]], 'throw or raise': [[7, 7]],
    class: [[10, 12], [15, 17]], 'method that can override': [[16, 17]],
  });
});

test('the units of a C# file: only a method marked override can override, and a catch names its exception or does not', async () => {
  const found = await units('A.cs', CS, ['method that can override', 'catch clause', 'catch clause that names its exception', 'interface', 'class', 'private member', 'local variable', 'test function', 'assertion', 'call']);
  assert.deepEqual(found, {
    'method that can override': [[6, 6]], 'catch clause': [[6, 6], [7, 7]], 'catch clause that names its exception': [[6, 6]], interface: [[2, 2]], class: [[3, 3], [4, 10]],
    'private member': [[5, 5]], 'local variable': [[6, 6]], 'test function': [[8, 9]], assertion: [[9, 9]], call: [[7, 7], [9, 9]],
  });
});

test('a finding flags the smallest unit around its line, two findings in one unit flag it once, and a finding in no unit is its own', () => {
  const ranges = [[1, 20], [5, 8], [30, 40]];
  assert.deepEqual(unitShare(ranges, []), { of: 3, flagged: 0 });
  assert.deepEqual(unitShare(ranges, [6]), { of: 3, flagged: 1 });
  assert.deepEqual(unitShare(ranges, [6, 7, 6]), { of: 3, flagged: 1 }, 'one unit however many findings it holds');
  assert.deepEqual(unitShare(ranges, [6, 12]), { of: 3, flagged: 2 }, 'the inner unit and the outer one');
  assert.deepEqual(unitShare(ranges, [20, 21, 30, 40, 41]), { of: 5, flagged: 4 }, 'lines 21 and 41 are in no unit, so each is one more, flagged');
  assert.deepEqual(unitShare([], [3]), { of: 1, flagged: 1 });
});

test('a check is counted in the files it reads: tests for a test check, TypeScript or plain JavaScript where it reads only one', () => {
  const product = (language) => ({ language, test: false });
  assert.equal(countedIn('trivial-assertion', { language: 'python', test: true }), true);
  assert.equal(countedIn('trivial-assertion', product('python')), false);
  assert.equal(countedIn('broad-catch', product('python')), true);
  assert.equal(countedIn('broad-catch', { language: 'python', test: true }), false);
  assert.deepEqual(['typescript', 'tsx', 'javascript', 'c-sharp'].map((l) => countedIn('explicit-any', product(l))), [true, true, false, true]);
  assert.deepEqual(['typescript', 'javascript', 'python'].map((l) => countedIn('override-arity', product(l))), [false, true, true]);
  assert.deepEqual([product('css'), { language: 'css', test: true }, product('javascript')].map((f) => countedIn('css-empty-block', f)), [true, true, false], 'every stylesheet, and only a stylesheet');
  assert.equal(countedIn('broad-catch', product('css')), false);
});

test('every check with a kind of unit names one this file can count, and a rule it does not know has no unit', () => {
  for (const [rule, unit] of Object.entries(UNITS)) assert.equal(typeof KINDS[unit.kind], 'function', `${rule}: ${unit.kind}`);
  assert.equal(unitOf('broad-catch'), 'catch clause');
  assert.equal(unitOf('hotspot'), 'file');
  assert.equal(unitOf('contract-changed'), 'commit');
  assert.equal(unitOf('no-such-rule'), null);
  assert.equal(unitOf('interface-widened'), null, 'a rule the audit removed has no unit');
});

test('the calibration script counts, at HEAD of a project, the units each check flags out of the units it checks', (t) => {
  const quiet = 'def other(path):\n    try:\n        return open(path).read()\n    except ValueError:\n        return None\n';
  const dir = makeRepo(t, { 'pkg/load.py': `def load(path):\n    try:\n        return open(path).read()\n    except Exception:\n        return None\n\n\n${quiet}`, 'tests/test_load.py': 'def test_load():\n    try:\n        assert True\n    except:\n        pass\n' });
  const run = spawnSync(process.execPath, [path.join(REPO, 'benchmarks/quality/calibrate-checks.mjs'), dir, '--corpus', 'py', '--head'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const { units, populations } = JSON.parse(run.stdout).at_head;
  assert.deepEqual(populations, { product: 1, test: 1, ts: 0, css: 0 });
  assert.deepEqual(units['broad-catch'], { kind: 'catch clause', of: 2, flagged: 1 }, 'the product file has two handlers, and the test file is not counted');
  assert.deepEqual(units['trivial-assertion'], { kind: 'assertion', of: 1, flagged: 1 }, 'a test check is counted in the test file');
  assert.deepEqual(units['condition-complexity'], { kind: 'function', of: 2, flagged: 0 });
});

// ------------------------------------------------------------------------------------------------ the record

const RECORD = fs.readFileSync(path.join(REPO, 'benchmarks/quality/records/calibration-2026-12.md'), 'utf8');
const cellsOf = (line) => line.split('|').slice(1, -1).map((c) => c.replace(/[`*]/g, '').trim());
const percent = (cell) => Number(/^(\d+(?:\.\d+)?)%$/.exec(cell)?.[1] ?? NaN);

// One row of a table as { candidate, rule, corpus, unit, share, units, highest, files, commits, verdict }, by the table's column names.
// Only a row of the table of widened checks has a candidate.
function rowOf(columns, cells) {
  const at = (name) => cells[columns.indexOf(name)];
  return {
    candidate: at('Candidate'), rule: at('Check'), corpus: at('Corpus'), unit: at('Unit'), share: at('Units flagged at HEAD'), units: at('Units'),
    highest: percent(at('Highest share at HEAD')), files: percent(at('Files flagged at HEAD')), commits: percent(at('Recent commits it reports on')), verdict: at('Verdict'),
  };
}

// Every row of the record's tables that have a unit column. A table is a block of lines: its header, a rule, then its rows.
function allUnitRows() {
  const tables = RECORD.split(/\n\n+/).filter((block) => block.startsWith('|')).map((block) => block.trim().split('\n').map(cellsOf));
  return tables.filter(([header]) => header.includes('Units flagged at HEAD')).flatMap(([header, , ...rows]) => rows.map((cells) => rowOf(header, cells)));
}

// The rows of the checks the gate still runs. The record is published and keeps the rows of the checks the audit of 2026-12-17 removed.
const unitRows = () => allUnitRows().filter((r) => !auditRemoved(r.rule));

test('every measured row of the calibration record has the check\'s unit, as the calibration script counts it', () => {
  const measured = RECORD.split('\n').filter((l) => /^\| (`[a-z-]+`|G-\d+) \| .*\d% \|/.test(l)).length;
  assert.ok(measured >= 140, `the record has its measured rows, found ${measured}`);
  assert.equal(allUnitRows().length, measured, 'every measured row is in a table with a unit column');
  for (const row of unitRows()) assert.equal(row.unit, unitOf(row.rule), `${row.rule} on ${row.corpus}`);
});

test('each row gives the share of the check\'s units it flags at HEAD, which is the count beside it', () => {
  for (const row of unitRows().filter((r) => r.unit !== 'commit')) {
    const [, flagged, of] = /^(\d+) of (\d+)\b/.exec(row.units) ?? [];
    assert.ok(of !== undefined, `${row.rule} on ${row.corpus} gives its units as "n of m", got ${row.units}`);
    assert.ok(Number(flagged) <= Number(of), `${row.rule} on ${row.corpus}`);
    const share = Number(of) === 0 ? 0 : (100 * Number(flagged)) / Number(of);
    assert.ok(Math.abs(percent(row.share) - share) <= 0.05, `${row.rule} on ${row.corpus}: ${row.share} is ${flagged} of ${of}`);
  }
});

test('a check whose unit is a commit has nothing to flag at HEAD, and its row says its commit share is its unit share', () => {
  const rows = unitRows().filter((r) => r.unit === 'commit');
  assert.ok(rows.length > 0);
  for (const row of rows) assert.equal(row.share, 'the commit share', `${row.rule} on ${row.corpus}`);
});

const LANGUAGE = { 'JavaScript/TypeScript': 'typescript', Python: 'python', 'C#': 'c-sharp' };
// Where a finding of `rule` in a file of `language` goes.
function placeOf(rule, language) {
  const ctx = { mode: 'project', violations: [], warnings: [] };
  report(ctx, { rule, file: 'x', line: 1, value: 1, limit: 0 }, language);
  return ctx.violations.length === 1 ? 'fails' : 'advice';
}

test('the first share of a row is the higher of its two shares at HEAD, of units and of files', () => {
  for (const row of unitRows()) {
    const units = row.unit === 'commit' ? 0 : percent(row.share);
    assert.equal(row.highest, Math.max(row.files, units), `${row.rule} on ${row.corpus}`);
  }
});

test('a new check fails a change only when its units, its files and its commits are each at most 5% on every corpus, and the gate agrees', () => {
  const checks = Map.groupBy(allUnitRows().filter((r) => r.candidate === undefined), (r) => r.rule);
  assert.equal(checks.size, 55);
  for (const [rule, rows] of [...checks].filter(([rule]) => !auditMoved(rule))) {
    const verdict = rows.every((r) => r.highest <= 5 && r.commits <= 5) ? 'fails' : 'advice';
    assert.deepEqual(rows.map((r) => r.verdict), rows.map(() => verdict), `${rule} in the record`);
    assert.equal(placeOf(rule, null), verdict, `${rule} in the gate`);
  }
});

test('the checks still run that are over 5% only by their share of units are advice', () => {
  const over = (rule) => unitRows().filter((r) => r.rule === rule && r.candidate === undefined).filter((r) => percent(r.share) > 5 && r.files <= 5 && r.commits <= 5);
  for (const rule of ['broad-catch', 'lost-cause', 'nested-ternary', 'base-names-derived']) {
    assert.ok(over(rule).length > 0, `${rule} is over 5% of its units on a corpus where its files and commits are not`);
    assert.equal(placeOf(rule, null), 'advice', rule);
  }
});

test('a widened check goes where its row of the record says, in the language of its corpus, unless the rule audit moved it', () => {
  const rows = allUnitRows().filter((r) => r.candidate !== undefined);
  assert.ok(rows.length >= 14);
  for (const row of rows.filter((r) => !auditMoved(r.rule))) assert.equal(placeOf(row.rule, LANGUAGE[row.corpus]), /^fails/.test(row.verdict) ? 'fails' : 'advice', `${row.rule} on ${row.corpus}: ${row.verdict}`);
});

test('the history rows are measured on the window that counts merges, and no unit share is left owed', () => {
  assert.equal(/were not re-run|still owed/.test(RECORD), false);
  assert.ok(/merges counted/i.test(RECORD), 'the record says which window the history rows were measured on');
});

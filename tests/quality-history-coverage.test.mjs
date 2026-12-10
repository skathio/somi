// The 2026-12 code quality research's history checks, G-27 `hotspot` and G-28 `co-change`, and follow-up F-19
// `uncovered-added-lines`. A check that reads git history reads at most the last 1,000 commits, and on a shallow history it says in
// the warnings that it was skipped and fails nothing. F-19 reads a coverage report only when the project has one. Fail or advice is
// settled later, so a finding is looked for in both lists, and the thresholds used are well clear of the research's start values.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { qualityGate } from '../scripts/lib/quality/gate.mjs';
import { repoQuality } from '../scripts/lib/quality/repo.mjs';
import { limitsFor } from '../scripts/lib/quality/limits.mjs';
import { listFiles, snapshotTree } from '../scripts/lib/git-tree.mjs';
import { makeRepo, writeFiles } from './helpers.mjs';

const CLOCK = '2031-01-01T00:00:00Z';
const ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
const START = 1767225600;
const CAP = 1000;

const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, env: ENV, encoding: 'utf8' }).trim();

function tempDir(t, prefix) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const data = (text) => `data ${Buffer.byteLength(text)}\n${text}\n`;

// One commit for git fast-import: each entry of `files` written whole. Commit times are fixed, one second apart.
function commitBlock(files, index) {
  const head = `commit refs/heads/main\ncommitter fixture <fixture@example.invalid> ${START + index} +0000\n${data(`commit ${index}`)}`;
  return head + Object.entries(files).map(([file, text]) => `M 100644 inline ${file}\n${data(text)}`).join('');
}

// A repository whose history is `commits`, oldest first, each a map of file to its new text. Built in one fast-import, since a
// history past the 1,000-commit window is too slow to commit one at a time.
function historyRepo(t, commits) {
  const dir = tempDir(t, 'somi-history-');
  git(dir, 'init', '-q', '-b', 'main');
  execFileSync('git', ['fast-import', '--quiet'], { cwd: dir, env: ENV, input: commits.map(commitBlock).join('') });
  git(dir, 'reset', '-q', '--hard', 'main');
  return dir;
}

// A copy of `dir` that holds only its last commit.
function shallowClone(t, dir) {
  const clone = path.join(tempDir(t, 'somi-shallow-'), 'repo');
  execFileSync('git', ['clone', '-q', '--depth', '1', `file://${dir}`, clone], { env: ENV, stdio: 'ignore' });
  assert.equal(git(clone, 'rev-parse', '--is-shallow-repository'), 'true');
  return clone;
}

// The gate's result at pr scope for `change` written over the repository's last commit.
async function gateOn(dir, change) {
  const head = git(dir, 'rev-parse', 'HEAD');
  writeFiles(dir, change);
  const tree = snapshotTree(dir);
  return qualityGate(dir, { from: head, to: tree, limits: limitsFor('pr'), mode: 'project', scope: 'pr', now: CLOCK, repoFiles: listFiles(dir, tree), forbid: [] });
}

const findings = (result) => [...result.violations, ...result.warnings];
const byRule = (list, rule) => list.filter((f) => f.rule === rule);
const mentions = (list, text) => list.some((f) => JSON.stringify(f).includes(text));
const filesOf = (list, rule) => [...new Set(byRule(list, rule).map((f) => f.file))].sort();
const times = (n, make) => Array.from({ length: n }, (_, i) => make(i));

// ------------------------------------------------------------------------------------------------------------------ fixtures

const jsValue = (i) => `export const v = ${i};\n`;
const pyValue = (i) => `V = ${i}\n`;
const csValue = (name, i) => `namespace App {\n  public static class ${name} {\n    public const int V = ${i};\n  }\n}\n`;

// A file well over the file complexity limit at every level: 30 functions of cognitive complexity 10 each.
const jsNested = (k) => `export function f${k}(a, b, c, d) {\n  if (a) {\n    if (b) {\n      if (c) {\n        if (d) {\n          return 1;\n        }\n      }\n    }\n  }\n  return 0;\n}\n`;
const pyNested = (k) => `def f${k}(a, b, c, d):\n    if a:\n        if b:\n            if c:\n                if d:\n                    return 1\n    return 0\n`;
const csNested = (k) => `    public static int F${k}(bool a, bool b, bool c, bool d) {\n      if (a) {\n        if (b) {\n          if (c) {\n            if (d) {\n              return 1;\n            }\n          }\n        }\n      }\n      return 0;\n    }\n`;
const JS_ADDED = 'export function added(a, b) {\n  if (a) {\n    if (b) {\n      return 1;\n    }\n  }\n  return 0;\n}\n';
const PY_ADDED = '\n\ndef added(a, b):\n    if a:\n        if b:\n            return 1\n    return 0\n';
const CS_ADDED = '    public static int Added(bool a, bool b) {\n      if (a) {\n        if (b) {\n          return 1;\n        }\n      }\n      return 0;\n    }\n';

const complexJs = (rev, added = '') => `${times(30, jsNested).join('')}${added}// rev ${rev}\n`;
const complexPy = (rev, added = '') => `${times(30, pyNested).join('\n\n')}${added}\n# rev ${rev}\n`;
const complexCs = (name, rev, added = '') => `namespace App {\n  public static class ${name} {\n${times(30, csNested).join('')}${added}  }\n}\n// rev ${rev}\n`;

const COMPLEX = {
  'src/hot.js': (rev, added) => complexJs(rev, added && JS_ADDED),
  'src/cold.js': (rev, added) => complexJs(rev, added && JS_ADDED),
  'src/hot.ts': (rev, added) => complexJs(rev, added && JS_ADDED),
  'src/cold.ts': (rev, added) => complexJs(rev, added && JS_ADDED),
  'pkg/hot.py': (rev, added) => complexPy(rev, added && PY_ADDED),
  'pkg/cold.py': (rev, added) => complexPy(rev, added && PY_ADDED),
  'src/Hot.cs': (rev, added) => complexCs('Hot', rev, added && CS_ADDED),
  'src/Cold.cs': (rev, added) => complexCs('Cold', rev, added && CS_ADDED),
};
const HOT = ['src/hot.js', 'src/hot.ts', 'pkg/hot.py', 'src/Hot.cs'];
const COLD = ['src/cold.js', 'src/cold.ts', 'pkg/cold.py', 'src/Cold.cs'];

const fillerFile = (k) => `src/filler${String(k).padStart(3, '0')}.js`;
// `n` commits, each changing one of `files` filler modules in turn.
const fillers = (n, files, from = 0) => times(n, (i) => ({ [fillerFile((from + i) % files)]: jsValue(from + i + 1) }));
const revisions = (file, n) => times(n, (i) => ({ [file]: COMPLEX[file](i + 1) }));
const pairs = (a, b, n) => times(n, (i) => ({ [a]: jsValue(i + 1), [b]: jsValue(i + 1) }));

// The first commit: every complex file, and `files` filler modules.
const base = (files) => ({ 'README.md': 'fixture\n', ...Object.fromEntries(Object.entries(COMPLEX).map(([file, make]) => [file, make(0)])), ...Object.fromEntries(times(files, (k) => [fillerFile(k), jsValue(0)])) });

// The change that adds a function to each complex file named.
const complexChange = (files) => Object.fromEntries(files.map((file) => [file, COMPLEX[file]('change', true)]));

// ------------------------------------------------------------------------------------------------------------------ G-27 hotspot

// Each hot file changed 30 times, each filler module 3 times and each cold file only in the first commit.
function hotspotHistory() {
  const hot = HOT.flatMap((file) => revisions(file, 30));
  return [base(60), ...hot, ...fillers(180, 60)];
}

test('hotspot fires when a change adds complexity to a complex file that changes often, in JS, TS, Python and C#, and not to one that rarely changes', async (t) => {
  const dir = historyRepo(t, hotspotHistory());
  const result = await gateOn(dir, complexChange([...HOT, ...COLD]));
  assert.deepEqual(result.unanalyzed, [], 'every fixture parses');
  assert.deepEqual(filesOf(findings(result), 'hotspot'), [...HOT].sort());
});

test('hotspot does not fire on a change that adds no complexity to a hot file', async (t) => {
  const dir = historyRepo(t, hotspotHistory());
  const change = Object.fromEntries(HOT.map((file) => [file, COMPLEX[file]('change')]));
  assert.deepEqual(byRule(findings(await gateOn(dir, change)), 'hotspot'), []);
});

test('the repo report lists the hot files among its hotspots and leaves out files that rarely change', async (t) => {
  const dir = historyRepo(t, hotspotHistory());
  const { summary } = await repoQuality(dir, { rev: git(dir, 'rev-parse', 'HEAD'), limits: limitsFor('repo'), now: CLOCK });
  assert.ok(Array.isArray(summary.hotspots), 'the summary has a hotspots list');
  for (const file of HOT) assert.ok(mentions(summary.hotspots, file), `${file} is a hotspot`);
  for (const file of COLD) assert.equal(mentions(summary.hotspots, file), false, `${file} is not a hotspot`);
});

// ----------------------------------------------------------------------------------------------------------------- G-28 co-change

// Each pair changed together in 8 commits, its two files written by `value`.
const CO_PAIRS = [
  ['src/a.js', 'src/b.js', () => jsValue],
  ['src/a.ts', 'src/b.ts', () => jsValue],
  ['pkg/a.py', 'pkg/b.py', () => pyValue],
  ['src/A.cs', 'src/B.cs', (file) => (i) => csValue(path.basename(file, '.cs'), i)],
];
const coPair = ([a, b, value]) => times(8, (i) => ({ [a]: value(a)(i + 1), [b]: value(b)(i + 1) }));

test('co-change names the file that changed with each changed file in almost every commit, in JS, TS, Python and C#', async (t) => {
  const history = [{ 'README.md': 'fixture\n' }, ...CO_PAIRS.flatMap(coPair)];
  // x.js changed with y.js 8 times but alone 60 times, so y.js does not usually change with it.
  const loose = [...pairs('src/x.js', 'src/y.js', 8), ...times(60, (i) => ({ 'src/x.js': jsValue(100 + i) }))];
  const dir = historyRepo(t, [...history, ...loose, ...fillers(5, 5)]);
  const change = { 'src/a.js': jsValue(99), 'src/a.ts': jsValue(99), 'pkg/a.py': pyValue(99), 'src/A.cs': csValue('A', 99), 'src/x.js': jsValue(999) };
  const list = byRule(findings(await gateOn(dir, change)), 'co-change');
  for (const [, b] of CO_PAIRS) assert.ok(mentions(list, b), `${b} usually changes with its pair`);
  assert.equal(mentions(list, 'src/y.js'), false, 'y.js changed with x.js in too few of its commits');
});

test('co-change says nothing when the change touches both files of a pair, and nothing for a file never changed with another', async (t) => {
  const dir = historyRepo(t, [{ 'README.md': 'fixture\n' }, ...pairs('src/a.js', 'src/b.js', 8), ...fillers(8, 4)]);
  assert.deepEqual(byRule(findings(await gateOn(dir, { 'src/a.js': jsValue(99), 'src/b.js': jsValue(99) })), 'co-change'), []);
  assert.deepEqual(byRule(findings(await gateOn(dir, { [fillerFile(0)]: jsValue(99) })), 'co-change'), []);
});

// Commits that each change a.js, b.js and enough other modules for `width` files in all.
const widePairs = (width) => times(8, (i) => ({ 'src/a.js': jsValue(i + 1), 'src/b.js': jsValue(i + 1), ...Object.fromEntries(times(width - 2, (k) => [fillerFile(k), jsValue(i * 100 + k)])) }));

test('co-change counts a commit that changes 30 files, and leaves out one that changes 31', async (t) => {
  const at = historyRepo(t, [{ 'README.md': 'fixture\n' }, ...widePairs(30)]);
  assert.ok(mentions(byRule(findings(await gateOn(at, { 'src/a.js': jsValue(99) })), 'co-change'), 'src/b.js'), 'a 30-file commit counts');
  const past = historyRepo(t, [{ 'README.md': 'fixture\n' }, ...widePairs(31)]);
  assert.equal(mentions(byRule(findings(await gateOn(past, { 'src/a.js': jsValue(99) })), 'co-change'), 'src/b.js'), false, 'a 31-file commit does not');
});

// ------------------------------------------------------------------------------------------------------- the 1,000-commit window

// Counted back from the change's base, which is commit 1: a.js changed with b.js in commits 993 to 1,000 and alone in 1,001 to
// 1,100, and hot.js changed in 1,101 to 1,140. Read past commit 1,000, a.js no longer usually changes with b.js and hot.js is a hotspot.
test('co-change and hotspot read no commit past the last 1,000', async (t) => {
  const older = [base(100), ...revisions('src/hot.js', 40), ...times(100, (i) => ({ 'src/a.js': jsValue(1000 + i) }))];
  const dir = historyRepo(t, [...older, ...pairs('src/a.js', 'src/b.js', 8), ...fillers(CAP - 8, 100)]);
  const list = findings(await gateOn(dir, { 'src/a.js': jsValue(99), ...complexChange(['src/hot.js']) }));
  assert.ok(mentions(byRule(list, 'co-change'), 'src/b.js'), 'the pairs inside the window are read');
  assert.deepEqual(byRule(list, 'hotspot'), [], 'the revisions past the window are not read');
});

// Counted the same way: hot.js changed in commits 961 to 1,000, and a.js with b.js in 1,001 to 1,008.
test('co-change and hotspot read the 1,000th commit back and not the 1,001st', async (t) => {
  const older = [base(100), ...pairs('src/a.js', 'src/b.js', 8), ...revisions('src/hot.js', 40)];
  const dir = historyRepo(t, [...older, ...fillers(CAP - 40, 100)]);
  const list = findings(await gateOn(dir, { 'src/a.js': jsValue(99), ...complexChange(['src/hot.js']) }));
  assert.deepEqual(filesOf(list, 'hotspot'), ['src/hot.js'], 'the revisions inside the window are read');
  assert.equal(mentions(byRule(list, 'co-change'), 'src/b.js'), false, 'the pairs past the window are not read');
});

// ----------------------------------------------------------------------------------------------------------- shallow history

const smallHistory = () => [base(10), ...pairs('src/a.js', 'src/b.js', 8), ...revisions('src/hot.js', 30), ...fillers(20, 10)];

test('on a shallow history, co-change and hotspot report in the warnings that they were skipped, and fail nothing', async (t) => {
  const full = historyRepo(t, smallHistory());
  const clone = shallowClone(t, full);
  const change = { 'src/a.js': jsValue(99) };
  assert.ok(mentions(byRule(findings(await gateOn(full, change)), 'co-change'), 'src/b.js'), 'the full history gives the finding');
  const result = await gateOn(clone, change);
  assert.deepEqual([...byRule(findings(result), 'co-change'), ...byRule(findings(result), 'hotspot')], []);
  assert.ok(mentions(result.warnings, 'co-change'), 'the warnings say co-change was skipped');
  assert.ok(mentions(result.warnings, 'hotspot'), 'the warnings say hotspot was skipped');
  assert.equal(result.ok, true);
});

test('on a shallow history, a change to a hot file gives no hotspot finding and fails nothing for it', async (t) => {
  const clone = shallowClone(t, historyRepo(t, smallHistory()));
  const result = await gateOn(clone, complexChange(['src/hot.js']));
  assert.deepEqual(byRule(findings(result), 'hotspot'), []);
  assert.ok(mentions(result.warnings, 'hotspot'), 'the warnings say hotspot was skipped');
});

test('on a shallow history, the repo report has no hotspots and its warnings say the check was skipped', async (t) => {
  const clone = shallowClone(t, historyRepo(t, smallHistory()));
  const { summary, warnings, violations } = await repoQuality(clone, { rev: git(clone, 'rev-parse', 'HEAD'), limits: limitsFor('repo'), now: CLOCK });
  assert.equal(mentions(summary.hotspots ?? [], 'src/hot.js'), false);
  assert.ok(mentions(warnings, 'hotspot'), 'the warnings say hotspot was skipped');
  assert.equal(mentions(violations, 'hotspot'), false);
});

// ---------------------------------------------------------------------------------------------------- F-19 uncovered-added-lines

// Lines 4 to 9 of each file are what the change adds.
const JS_START = 'export function base(a) {\n  return a + 1;\n}\n';
const JS_GROWN = `${JS_START}export function more(a) {\n  if (a) {\n    return 1;\n  }\n  return 0;\n}\n`;
const PY_START = 'def base(a):\n    return a + 1\n\n';
const PY_GROWN = `${PY_START}def more(a):\n    if a:\n        return 1\n    return 0\n`;
const CS_START = 'namespace App {\n  public static class Calc {\n    public static int Base(int a) {\n      return a + 1;\n    }\n';
const CS_GROWN = `${CS_START}    public static int More(int a) {\n      if (a > 0) {\n        return 1;\n      }\n      return 0;\n    }\n  }\n}\n`;
const CS_FILE = `${CS_START}  }\n}\n`;

// An lcov record per file: { file: { line: hits } }.
const lcov = (files) => Object.entries(files).map(([file, hits]) => `TN:\nSF:${file}\n${Object.entries(hits).map(([line, n]) => `DA:${line},${n}`).join('\n')}\nend_of_record\n`).join('');

// A Cobertura report as coverage.py and coverlet write it: file names relative to the source folder.
function cobertura(dir, files) {
  const lines = (hits) => Object.entries(hits).map(([line, n]) => `<line number="${line}" hits="${n}"/>`).join('');
  const classes = Object.entries(files).map(([file, hits]) => `<class name="${path.basename(file)}" filename="${file}" line-rate="0" branch-rate="0" complexity="0"><methods/><lines>${lines(hits)}</lines></class>`).join('');
  return `<?xml version="1.0" ?>\n<coverage version="7.4" line-rate="0" branch-rate="0" timestamp="1" complexity="0"><sources><source>${dir}</source></sources><packages><package name="app" line-rate="0" branch-rate="0" complexity="0"><classes>${classes}</classes></package></packages></coverage>\n`;
}

const flagged = (result) => byRule(findings(result), 'uncovered-added-lines').map((f) => `${f.file}:${f.line}`).sort();

test('uncovered-added-lines flags each added line lcov.info marks unhit, in JS and TS, and no added line it marks hit nor any old line', async (t) => {
  const dir = makeRepo(t, { 'src/one.js': JS_START, 'src/two.ts': JS_START, 'src/none.js': JS_START, '.gitignore': '.somi\n' });
  const report = lcov({
    'src/one.js': { 1: 1, 2: 0, 4: 1, 5: 1, 6: 0, 8: 1 },
    'src/two.ts': { 1: 1, 2: 1, 4: 1, 5: 1, 6: 0, 8: 0 },
    'src/none.js': { 1: 1, 2: 0, 4: 1, 5: 1, 6: 1, 8: 1 },
  });
  const result = await gateOn(dir, { 'src/one.js': JS_GROWN, 'src/two.ts': JS_GROWN, 'src/none.js': JS_GROWN, 'coverage/lcov.info': report });
  assert.deepEqual(flagged(result), ['src/one.js:6', 'src/two.ts:6', 'src/two.ts:8']);
});

test('uncovered-added-lines flags each added line coverage.xml marks unhit, in Python and C#, and no added line it marks hit', async (t) => {
  const dir = makeRepo(t, { 'pkg/one.py': PY_START, 'pkg/none.py': PY_START, 'src/Calc.cs': CS_FILE, '.gitignore': '.somi\n' });
  const report = cobertura(fs.realpathSync(dir), {
    'pkg/one.py': { 1: 1, 2: 0, 4: 1, 5: 1, 6: 0, 7: 1 },
    'pkg/none.py': { 1: 1, 2: 1, 4: 1, 5: 1, 6: 1, 7: 1 },
    'src/Calc.cs': { 3: 1, 4: 0, 6: 1, 7: 1, 8: 0, 10: 0 },
  });
  const result = await gateOn(dir, { 'pkg/one.py': PY_GROWN, 'pkg/none.py': PY_GROWN, 'src/Calc.cs': CS_GROWN, 'coverage.xml': report });
  assert.deepEqual(flagged(result), ['pkg/one.py:6', 'src/Calc.cs:8', 'src/Calc.cs:10'].sort());
});

test('uncovered-added-lines is silent when the project has neither lcov.info nor coverage.xml', async (t) => {
  const dir = makeRepo(t, { 'src/one.js': JS_START, 'pkg/one.py': PY_START, '.gitignore': '.somi\n' });
  const result = await gateOn(dir, { 'src/one.js': JS_GROWN, 'pkg/one.py': PY_GROWN });
  assert.deepEqual(flagged(result), []);
  for (const text of ['uncovered-added-lines', 'lcov', 'coverage.xml']) assert.equal(mentions(findings(result), text), false, `nothing mentions ${text}`);
});

// Defences around the checks that read what the change itself does not hold: a project's coverage report, the project's git history,
// and the limits a project's config sets. Each test here fails without the defence it names.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { qualityGate } from '../scripts/lib/quality/gate.mjs';
import { readHistory } from '../scripts/lib/quality/history.mjs';
import { repoQuality } from '../scripts/lib/quality/repo.mjs';
import { readCobertura } from '../scripts/lib/quality/coverage-cobertura.mjs';
import { readLcov, repoPath } from '../scripts/lib/quality/coverage-reports.mjs';
import { limitsFor, resolveLimits } from '../scripts/lib/quality/limits.mjs';
import { listFiles, snapshotTree } from '../scripts/lib/git-tree.mjs';
import { makeRepo, writeFiles } from './helpers.mjs';

const CLOCK = '2031-01-01T00:00:00Z';
const ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
const RULE = 'uncovered-added-lines';
const BASE = 'export const one = 1;\n';
const GROWN = 'export const one = 1;\nexport const two = 2;\n';

const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, env: ENV, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function tempDir(t, prefix) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const lcov = (file, hits) => `TN:\nSF:${file}\n${Object.entries(hits).map(([line, n]) => `DA:${line},${n}`).join('\n')}\nend_of_record\n`;
const cobertura = (sources, classes) => `<?xml version="1.0" ?>\n<coverage><sources>${sources.map((s) => `<source>${s}</source>`).join('')}</sources><packages><package name="app"><classes>${classes}</classes></package></packages></coverage>\n`;

async function gate(dir, { from, to, mode = 'project' }) {
  return qualityGate(dir, { from, to, limits: limitsFor('pr'), mode, now: CLOCK, repoFiles: listFiles(dir, to), forbid: [] });
}

// The gate on the working tree written over the last commit. `last` is written after the rest, so a report in it is newer than the code.
async function gateOn(dir, change, last = {}) {
  const from = git(dir, 'rev-parse', 'HEAD');
  writeFiles(dir, change);
  writeFiles(dir, last);
  return gate(dir, { from, to: snapshotTree(dir) });
}

const all = (result) => [...result.violations, ...result.warnings];
const uncovered = (result) => all(result).filter((f) => f.rule === RULE);
const skippedFor = (result, check) => result.warnings.filter((w) => w.rule === 'check-skipped' && w.name === check);

// ------------------------------------------------------------------------------------------------------------------ coverage reports

test('a committed coverage link to a folder outside the project is not followed, and the report there is never read', async (t) => {
  const dir = makeRepo(t, { 'src/app.js': BASE, '.gitignore': '.somi\n' });
  const outside = tempDir(t, 'somi-outside-');
  fs.symlinkSync(outside, path.join(dir, 'coverage'));
  writeFiles(dir, { 'src/app.js': GROWN });
  writeFiles(outside, { 'lcov.info': lcov('src/app.js', { 2: 0 }) });
  const report = path.join(outside, 'lcov.info');
  const read = fs.readFileSync;
  const opened = [];
  fs.readFileSync = (file, ...rest) => { opened.push(String(file)); return read(file, ...rest); };
  let result;
  try { result = await gate(dir, { from: git(dir, 'rev-parse', 'HEAD'), to: snapshotTree(dir) }); } finally { fs.readFileSync = read; }
  assert.deepEqual(uncovered(result), []);
  const linked = path.join(dir, 'coverage', 'lcov.info');
  assert.equal(opened.some((f) => f === report || f === linked), false, 'the report outside is never opened');
  // The same report in a real folder of the project is read, so the fixture is one the check would otherwise flag.
  fs.unlinkSync(path.join(dir, 'coverage'));
  writeFiles(dir, { 'coverage/lcov.info': lcov('src/app.js', { 2: 0 }) });
  const real = await gate(dir, { from: git(dir, 'rev-parse', 'HEAD'), to: snapshotTree(dir) });
  assert.deepEqual(uncovered(real).map((f) => [f.file, f.line]), [['src/app.js', 2]]);
});

test('a coverage report that cannot be read is skipped with a warning, and the gate still passes', { skip: process.getuid?.() === 0 && 'root reads any file' }, async (t) => {
  // The report is ignored, as projects ignore their coverage output, so the snapshot of the working tree does not read it either.
  const dir = makeRepo(t, { 'src/app.js': BASE, '.gitignore': '.somi\ncoverage\n' });
  const report = path.join(dir, 'coverage', 'lcov.info');
  t.after(() => { if (fs.existsSync(report)) fs.chmodSync(report, 0o644); });
  const result = await gateOn(dir, { 'src/app.js': GROWN }, { 'coverage/lcov.info': lcov('src/app.js', { 2: 0 }) });
  assert.deepEqual(uncovered(result).map((f) => f.line), [2], 'the fixture is flagged while the report can be read');
  git(dir, 'add', '-A');
  git(dir, '-c', 'user.name=f', '-c', 'user.email=f@example.invalid', 'commit', '-q', '-m', 'grown');
  writeFiles(dir, { 'src/app.js': `${GROWN}export const three = 3;\n` });
  writeFiles(dir, { 'coverage/lcov.info': lcov('src/app.js', { 3: 0 }) });
  fs.chmodSync(report, 0o000);
  const denied = await gate(dir, { from: git(dir, 'rev-parse', 'HEAD'), to: snapshotTree(dir) });
  assert.equal(denied.ok, true, JSON.stringify(denied.violations));
  assert.equal(denied.violations.some((v) => v.rule === RULE), false);
  assert.equal(skippedFor(denied, RULE).length, 1);
  assert.match(skippedFor(denied, RULE)[0].message, /could not be read/);
});

test('a Cobertura report with 10,000 sources and 10,000 classes looks on disk only for the files the change holds', async (t) => {
  const dir = makeRepo(t, { 'src/app.js': BASE, '.gitignore': '.somi\n' });
  const sources = ['.', ...Array.from({ length: 9999 }, (_, i) => `nowhere${i}`)];
  const classes = Array.from({ length: 9999 }, (_, i) => `<class filename="other/f${i}.js"><lines><line number="1" hits="0"/></lines></class>`).join('')
    + '<class filename="src/app.js"><lines><line number="2" hits="0"/></lines></class>';
  const exists = fs.existsSync;
  let calls = 0;
  const changedFiles = 2;
  const bound = changedFiles * sources.length;
  fs.existsSync = (file) => {
    if (String(file).startsWith(dir) && ++calls > bound) throw new Error(`existsSync called more than ${bound} times`);
    return exists(file);
  };
  let result;
  try { result = await gateOn(dir, { 'src/app.js': GROWN }, { 'coverage.xml': cobertura(sources, classes) }); } finally { fs.existsSync = exists; }
  assert.ok(calls <= bound, `${calls} calls`);
  assert.deepEqual(uncovered(result).map((f) => [f.file, f.line]), [['src/app.js', 2]]);
});

test('an lcov DA record whose hits are not a count names no unrun line', async (t) => {
  const dir = makeRepo(t, { 'src/app.js': BASE, '.gitignore': '.somi\n' });
  const result = await gateOn(dir, { 'src/app.js': GROWN }, { 'coverage/lcov.info': 'TN:\nSF:src/app.js\nDA:2,x\nend_of_record\n' });
  assert.deepEqual(uncovered(result), []);
});

test('a Cobertura line with no hits attribute names no unrun line', async (t) => {
  const dir = makeRepo(t, { 'src/app.js': BASE, '.gitignore': '.somi\n' });
  const result = await gateOn(dir, { 'src/app.js': GROWN }, { 'coverage.xml': cobertura(['.'], '<class filename="src/app.js"><lines><line number="2"/></lines></class>') });
  assert.deepEqual(uncovered(result), []);
});

test('a Cobertura report of many unclosed classes still gives the hits of the one closed class, and only to it', () => {
  const root = fs.realpathSync(os.tmpdir());
  const text = '<class filename="a.js">'.repeat(200000) + '<class filename="b.js"><lines><line number="1" hits="3"/></lines></class>';
  const hits = new Map();
  readCobertura(text, { root, roots: [root] }, hits);
  assert.equal(hits.get('b.js')?.get(1), 3);
  assert.equal(hits.has('a.js'), false);
});

test('a Cobertura class of unclosed line tags or unclosed quotes reads in one pass and gives no hits', () => {
  const root = fs.realpathSync(os.tmpdir());
  for (const body of ['<line'.repeat(200000), '<line number="'.repeat(100000), `<line number="1" hits="${'x'.repeat(400000)}`]) {
    const hits = new Map();
    readCobertura(`<class filename="a.js">${body}</class>`, { root, roots: [root] }, hits);
    assert.equal(hits.has('a.js'), false);
  }
});

test('Cobertura attributes are read by whole name, in any order, and a <lines> wrapper is not a line', () => {
  const root = fs.realpathSync(os.tmpdir());
  const hits = new Map();
  const body = '<lines><line hits="2" number="4"/><line xnumber="9" number="5" hits="0"/><line number="6" branch="false" hits="1"></line></lines>';
  readCobertura(`<class filename="a.js">${body}</class>`, { root, roots: [root] }, hits);
  assert.deepEqual([...hits.get('a.js')].sort(([a], [b]) => a - b), [[4, 2], [5, 0], [6, 1]]);
});

test('a report of a working tree that differs from the change scored is skipped, not read against the change', async (t) => {
  const dir = makeRepo(t, { 'src/app.js': BASE, '.gitignore': '.somi\n' });
  const from = git(dir, 'rev-parse', 'HEAD');
  writeFiles(dir, { 'src/app.js': GROWN });
  git(dir, 'add', '-A');
  git(dir, '-c', 'user.name=f', '-c', 'user.email=f@example.invalid', 'commit', '-q', '-m', 'grown');
  const to = git(dir, 'rev-parse', 'HEAD');
  writeFiles(dir, { 'src/app.js': 'export const one = 1;\nexport const changed = 9;\nexport const more = 3;\n' });
  writeFiles(dir, { 'coverage/lcov.info': lcov('src/app.js', { 2: 0 }) });
  const result = await gate(dir, { from, to });
  assert.equal(result.violations.some((v) => v.rule === RULE), false);
  assert.equal(result.warnings.some((w) => w.rule === RULE), false);
  assert.equal(skippedFor(result, RULE).length, 1);
});

// The change committed with LF line ends, then `worktree` written over the file with the report. Returns the gate's result.
async function committedThenWritten(t, worktree) {
  const dir = makeRepo(t, { 'src/app.js': BASE, '.gitignore': '.somi\n' });
  const from = git(dir, 'rev-parse', 'HEAD');
  writeFiles(dir, { 'src/app.js': GROWN });
  git(dir, 'add', '-A');
  git(dir, '-c', 'user.name=f', '-c', 'user.email=f@example.invalid', 'commit', '-q', '-m', 'grown');
  const to = git(dir, 'rev-parse', 'HEAD');
  writeFiles(dir, { 'src/app.js': worktree });
  writeFiles(dir, { 'coverage/lcov.info': lcov('src/app.js', { 1: 1, 2: 0 }) });
  return gate(dir, { from, to });
}

test('a report of a CRLF working tree is scored against the LF change, since only the line ends differ', async (t) => {
  const result = await committedThenWritten(t, GROWN.replace(/\n/g, '\r\n'));
  assert.deepEqual(uncovered(result).map((f) => [f.file, f.line]), [['src/app.js', 2]]);
  assert.deepEqual(skippedFor(result, RULE), []);
});

test('a CRLF working tree that also differs in its text is still skipped', async (t) => {
  const result = await committedThenWritten(t, 'export const one = 1;\r\nexport const changed = 9;\r\n');
  assert.deepEqual(uncovered(result), []);
  assert.equal(skippedFor(result, RULE).length, 1);
});

test('a lone CR is a difference in the text, not a line end, and the report is skipped', async (t) => {
  const result = await committedThenWritten(t, 'export const one = 1;\rexport const two = 2;\n');
  assert.deepEqual(uncovered(result), []);
  assert.equal(skippedFor(result, RULE).length, 1);
});

test('a benchmark draw reads no coverage report', async (t) => {
  const dir = makeRepo(t, { 'src/app.js': BASE, '.gitignore': '.somi\n' });
  const from = git(dir, 'rev-parse', 'HEAD');
  writeFiles(dir, { 'src/app.js': GROWN });
  writeFiles(dir, { 'coverage/lcov.info': lcov('src/app.js', { 2: 0 }) });
  const to = snapshotTree(dir);
  assert.deepEqual(uncovered(await gate(dir, { from, to })).map((f) => f.line), [2], 'in a project the report is read');
  const result = await gate(dir, { from, to, mode: 'benchmark' });
  assert.equal(all(result).some((f) => f.rule === RULE || f.name === RULE), false);
});

// ------------------------------------------------------------------------------------------------------------------ git history

// A commit object with an OpenPGP signature header over `tree` and `parent`, written straight to the object store.
function signedCommit(dir, tree, parent, message) {
  const body = `tree ${tree}\nparent ${parent}\nauthor f <f@example.invalid> 1767225600 +0000\ncommitter f <f@example.invalid> 1767225600 +0000\n`
    + 'gpgsig -----BEGIN PGP SIGNATURE-----\n \n iQEz\n -----END PGP SIGNATURE-----\n\n' + `${message}\n`;
  return execFileSync('git', ['hash-object', '-t', 'commit', '-w', '--stdin'], { cwd: dir, env: ENV, input: body, encoding: 'utf8' }).trim();
}

test('reading the history never runs the signature program a repository names, and holds only the files commits changed', (t) => {
  const dir = makeRepo(t, { 'src/app.js': BASE, '.gitignore': '.somi\n' });
  const tools = tempDir(t, 'somi-sig-');
  const marker = path.join(tools, 'marker');
  const program = path.join(tools, 'verify.sh');
  fs.writeFileSync(program, `#!/bin/sh\ntouch '${marker}'\necho "signature words" >&2\nexit 1\n`, { mode: 0o755 });
  for (const [file, text] of [['src/b.js', 'export const b = 1;\n'], ['src/c.js', 'export const c = 1;\n']]) {
    writeFiles(dir, { [file]: text });
    git(dir, 'add', '-A');
    const commit = signedCommit(dir, git(dir, 'write-tree'), git(dir, 'rev-parse', 'HEAD'), `add ${file}`);
    git(dir, 'reset', '-q', '--hard', commit);
  }
  git(dir, 'config', 'log.showSignature', 'true');
  git(dir, 'config', 'gpg.program', program);
  const history = readHistory(dir, git(dir, 'rev-parse', 'HEAD'));
  assert.equal(fs.existsSync(marker), false, 'the signature program never ran');
  assert.deepEqual([...history.revisions.keys()].sort(), ['.gitignore', 'src/app.js', 'src/b.js', 'src/c.js']);
});

// A repository of three commits that serves partial clones.
function servedRepo(t) {
  const dir = makeRepo(t, { 'src/app.js': BASE, '.gitignore': '.somi\n' });
  git(dir, 'config', 'uploadpack.allowFilter', 'true');
  for (const n of [2, 3]) {
    writeFiles(dir, { [`src/m${n}/v.js`]: `export const v = ${n};\n` });
    git(dir, 'add', '-A');
    git(dir, '-c', 'user.name=f', '-c', 'user.email=f@example.invalid', 'commit', '-q', '-m', `c${n}`);
  }
  return dir;
}

function partialClone(t, source) {
  const clone = path.join(tempDir(t, 'somi-partial-'), 'repo');
  execFileSync('git', ['clone', '-q', '--filter=tree:0', `file://${source}`, clone], { env: ENV, stdio: 'ignore' });
  return clone;
}

test('a partial clone whose remote is gone skips hotspot with a warning rather than stopping the repo report', async (t) => {
  const clone = partialClone(t, servedRepo(t));
  git(clone, 'remote', 'remove', 'origin');
  const result = await repoQuality(clone, { rev: git(clone, 'rev-parse', 'HEAD'), limits: limitsFor('repo'), now: CLOCK });
  assert.equal(skippedFor(result, 'hotspot').length, 1);
});

test('a partial clone counts as missing history, so reading it fetches nothing', (t) => {
  const clone = partialClone(t, servedRepo(t));
  const history = readHistory(clone, git(clone, 'rev-parse', 'HEAD'));
  assert.match(history.skipped ?? '', /partial/);
});

// ------------------------------------------------------------------------------------------------------------------ limits

test('a project config naming constructor or __proto__ as a limit group or key changes nothing outside the limits and is reported', () => {
  const keys = Object.keys;
  const toString = Object.prototype.toString;
  try {
    const constructor = resolveLimits({ project: { quality: { constructor: { keys: 5 } } } });
    assert.equal(Object.keys, keys);
    assert.ok(constructor.ignored.some((i) => i.where === 'project' && i.key === 'quality.constructor'));
    const proto = resolveLimits({ project: JSON.parse('{"quality":{"__proto__":{"toString":5}}}') });
    assert.equal(Object.prototype.toString, toString);
    assert.ok(proto.ignored.some((i) => i.where === 'project' && i.key === 'quality.__proto__'));
    const inner = resolveLimits({ project: JSON.parse('{"quality":{"file":{"constructor":5,"__proto__":5}}}') });
    assert.deepEqual(inner.ignored.filter((i) => i.key.startsWith('quality.file.')).map((i) => i.key).sort(), ['quality.file.__proto__', 'quality.file.constructor']);
    assert.equal(Object.hasOwn(inner.limits.file, 'constructor'), false);
  } finally {
    Object.keys = keys;
    Object.prototype.toString = toString;
  }
});

test('a relative path a coverage report names is dropped when it leads outside the repository', () => {
  assert.equal(repoPath([], '../../etc/passwd'), null);
  assert.equal(repoPath([], 'src/../../x.js'), null);
  assert.equal(repoPath([], '..'), null);
  assert.equal(repoPath([], './src/a.js'), 'src/a.js');
  assert.equal(repoPath([], 'src\\lib\\..\\a.js'), 'src/a.js');
  assert.equal(repoPath([], '..hidden/a.js'), '..hidden/a.js');
});

test('an lcov report keeps the hits of the files the caller wants, and of every file when it names none', () => {
  const report = 'SF:src/a.js\nDA:1,0\nDA:2,3\nend_of_record\nSF:src/b.js\nDA:1,0\nend_of_record\nDA:9,0\n';
  const some = new Map();
  readLcov(report, [], some, (f) => f === 'src/a.js');
  assert.deepEqual([...some].map(([f, l]) => [f, [...l]]), [['src/a.js', [[1, 0], [2, 3]]]]);
  const all = new Map();
  readLcov(report, [], all);
  assert.deepEqual([...all.keys()], ['src/a.js', 'src/b.js']);
});

// The history check on a shallow checkout. `hotspot`, which only the repo report runs, reads a window of up to 1,000 commits back from
// the commit the report is on, and runs whenever no commit in that window is a shallow boundary: a checkout that is shallow somewhere
// else, or that was cloned shallow and deepened, is enough. When the window is cut short, missing or unreadable, it is skipped, fails
// nothing, and says why with a reason from a fixed set. The somi_quality MCP result reports the same as `coverage`. A commit or a pull
// request reads no history, so a shallow clone skips nothing there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { qualityGate } from '../scripts/lib/quality/gate.mjs';
import { readHistory } from '../scripts/lib/quality/history.mjs';
import { repoQuality } from '../scripts/lib/quality/repo.mjs';
import { limitsFor } from '../scripts/lib/quality/limits.mjs';
import { listFiles, snapshotTree } from '../scripts/lib/git-tree.mjs';
import { REPO, makeRepo, somi, writeFiles } from './helpers.mjs';

const CLOCK = '2031-01-01T00:00:00Z';
const GIT_ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
const COMMIT_ENV = { ...GIT_ENV, GIT_AUTHOR_NAME: 'fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z', GIT_COMMITTER_NAME: 'fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z' };
const FIRST_COMMIT_TIME = 1767225600;
const HISTORY_WINDOW = 1000;
const SKIP_REASONS = ['shallow', 'partial', 'no-history', 'unreadable', 'coverage-report'];
const EMPTY_TREE = execFileSync('git', ['hash-object', '-t', 'tree', '--stdin'], { input: '', encoding: 'utf8' }).trim();

const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, env: COMMIT_ENV, encoding: 'utf8' }).trim();

function tempDir(t, prefix) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const data = (text) => `data ${Buffer.byteLength(text)}\n${text}\n`;

// One commit for git fast-import, each entry of `files` written whole, one second after the one before.
function commitBlock(files, index) {
  const head = `commit refs/heads/main\ncommitter fixture <fixture@example.invalid> ${FIRST_COMMIT_TIME + index} +0000\n${data(`commit ${index}`)}`;
  return head + Object.entries(files).map(([file, text]) => `M 100644 inline ${file}\n${data(text)}`).join('');
}

// A repository whose history is `commits`, oldest first, built in one fast-import.
function historyRepo(t, commits) {
  const dir = tempDir(t, 'somi-window-');
  git(dir, 'init', '-q', '-b', 'main');
  execFileSync('git', ['fast-import', '--quiet'], { cwd: dir, env: GIT_ENV, input: commits.map(commitBlock).join('') });
  git(dir, 'reset', '-q', '--hard', 'main');
  return dir;
}

// A copy of `origin` cloned with the git options given, such as --depth or --filter.
function cloneOf(t, origin, ...options) {
  const clone = path.join(tempDir(t, 'somi-window-clone-'), 'repo');
  execFileSync('git', ['clone', '-q', ...options, `file://${origin}`, clone], { env: GIT_ENV, stdio: 'ignore' });
  return clone;
}

// The gate's result at pr scope for `change` written over the repository's last commit.
async function gateOn(dir, change) {
  writeFiles(dir, change);
  const tree = snapshotTree(dir);
  return qualityGate(dir, { from: git(dir, 'rev-parse', 'HEAD'), to: tree, limits: limitsFor('pr'), mode: 'project', scope: 'pr', now: CLOCK, repoFiles: listFiles(dir, tree), forbid: [] });
}

// The repo report on `dir` with `change` written over its last commit, measured as the working tree's snapshot is.
async function repoOn(dir, change = {}) {
  writeFiles(dir, change);
  return repoQuality(dir, { rev: snapshotTree(dir), limits: limitsFor('repo'), now: CLOCK });
}

// The history window at the last commit: each file's revisions, or why it was skipped.
const windowOf = (dir) => {
  const history = readHistory(dir, git(dir, 'rev-parse', 'HEAD'));
  return history.skipped ? { reason: history.reason } : { revisions: [...history.revisions].sort() };
};

const times = (n, make) => Array.from({ length: n }, (_, i) => make(i));
const jsValue = (i) => `export const v = ${i};\n`;
const fillerFile = (k) => `src/filler${String(k).padStart(3, '0')}.js`;
const fillers = (n, files, from = 0) => times(n, (i) => ({ [fillerFile((from + i) % files)]: jsValue(from + i + 1) }));
const pairs = (a, b, n) => times(n, (i) => ({ [a]: jsValue(i + 1), [b]: jsValue(i + 1) }));
const firstCommit = (files) => ({ 'README.md': 'fixture\n', ...Object.fromEntries(times(files, (k) => [fillerFile(k), jsValue(0)])) });

// 50 commits: a.js always changed with b.js, then filler.
const SHORT_HISTORY_COMMITS = 50;
const shortHistory = () => [firstCommit(10), ...pairs('src/a.js', 'src/b.js', 8), ...fillers(SHORT_HISTORY_COMMITS - 9, 10)];
// 1,101 commits: 100 old ones past the window, then the pairs and the fillers that fill the last 1,000.
const longHistory = () => [firstCommit(10), ...fillers(100, 10), ...pairs('src/a.js', 'src/b.js', 8), ...fillers(HISTORY_WINDOW - 8, 10, 100)];
const PAIR_CHANGE = { 'src/a.js': jsValue(999) };
const FAILING_CHANGE = { 'src/app.js': 'export const pick = (a, b, c, d, e, f) => [a, b, c, d, e, f];\n' };

const skipWarnings = (result) => result.warnings.filter((w) => w.rule === 'check-skipped');

// Asserts hotspot alone was skipped with `reason`, its message saying every text in `mustSay`.
function assertHotspotSkipped(warnings, reason, mustSay, label) {
  const skips = warnings.filter((w) => w.rule === 'check-skipped');
  assert.deepEqual(skips.map((w) => [w.name, w.reason]), [['hotspot', reason]], label);
  for (const w of skips) assert.ok(mustSay.every((text) => w.message.includes(text)), `${label}: ${w.message}`);
}

// ---------------------------------------------------------------------------------------------------------------- the window

test('a shallow clone whose 1,000-commit window holds no boundary reads the full clone\'s window, and the repo report skips nothing', async (t) => {
  const origin = historyRepo(t, longHistory());
  const full = windowOf(cloneOf(t, origin));
  assert.ok(full.revisions, 'the full clone reads its window');
  const clone = cloneOf(t, origin, '--depth', String(HISTORY_WINDOW + 1));
  assert.deepEqual(windowOf(clone), full, 'the window is the full clone\'s');
  assert.deepEqual(skipWarnings(await repoOn(clone)), [], 'nothing is skipped');
});

test('a shallow clone with a boundary in its 1,000-commit window skips hotspot with the deepen count, and fails nothing', async (t) => {
  const origin = historyRepo(t, longHistory());
  const rows = [{ depth: 1, deepen: 1001 }, { depth: 500, deepen: 502 }, { depth: HISTORY_WINDOW, deepen: 2 }];
  for (const { depth, deepen } of rows) {
    const clone = cloneOf(t, origin, '--depth', String(depth));
    const result = await repoOn(clone);
    assert.deepEqual(result.summary.hotspots, [], `depth ${depth}: no hotspot`);
    assertHotspotSkipped(result.warnings, 'shallow', ['at least', `git fetch --deepen=${deepen}`], `depth ${depth}`);
    assert.equal(result.ok, (await repoOn(cloneOf(t, origin))).ok, `depth ${depth}: the skip changes no ok`);
  }
});

test('a complete history shorter than 1,000 commits is read whole, full, deepened past its root, or shallow only on an unrelated branch', async (t) => {
  const origin = historyRepo(t, shortHistory());
  const tree = git(origin, 'rev-parse', 'HEAD^{tree}');
  const side = git(origin, 'commit-tree', tree, '-m', 'side root');
  git(origin, 'update-ref', 'refs/heads/side', git(origin, 'commit-tree', tree, '-p', side, '-m', 'side tip'));
  const full = windowOf(cloneOf(t, origin));
  assert.ok(full.revisions, 'the full clone reads its window');
  const deepened = (dir) => git(dir, 'fetch', '-q', '--deepen=60', 'origin');
  const rows = [
    { name: 'a full clone', depth: [], after: () => {}, shallow: 'false' },
    { name: 'cloned at depth 1 and deepened by 60', depth: ['--depth', '1'], after: deepened, shallow: 'false' },
    { name: 'deepened, with another branch fetched shallow', depth: ['--depth', '1'], after: (dir) => { deepened(dir); git(dir, 'fetch', '-q', '--depth', '1', 'origin', 'side:refs/remotes/origin/side'); }, shallow: 'true' },
  ];
  for (const row of rows) {
    const clone = cloneOf(t, origin, ...row.depth);
    row.after(clone);
    assert.equal(git(clone, 'rev-parse', '--is-shallow-repository'), row.shallow, `${row.name}: the setup`);
    assert.deepEqual(windowOf(clone), full, `${row.name}: the window is the full clone's`);
    assert.deepEqual(skipWarnings(await repoOn(clone)), [], `${row.name}: nothing is skipped`);
  }
});

test('a pull request scored with --base and --head on a clone shallow just past its base reads no history, so it skips nothing', (t) => {
  const origin = historyRepo(t, longHistory());
  const head = git(origin, 'rev-parse', 'HEAD');
  const base = git(origin, 'rev-parse', 'HEAD~5');
  const r = somi(cloneOf(t, origin, '--depth', '6'), ['quality', `--base=${base}`, `--head=${head}`]);
  assert.ok(r.json, r.stderr);
  assert.deepEqual(r.json.warnings.filter((w) => w.rule === 'check-skipped' || w.rule === 'hotspot'), []);
});

// The hotspot skip warnings at repo scope on a clone of a long history `depth` deep.
async function repoHotspotSkips(t, depth) {
  const clone = cloneOf(t, historyRepo(t, longHistory()), '--depth', String(depth));
  const { warnings } = await repoQuality(clone, { rev: git(clone, 'rev-parse', 'HEAD'), limits: limitsFor('repo'), now: CLOCK });
  return warnings.filter((w) => w.rule === 'check-skipped' && w.name === 'hotspot');
}

test('at repo scope, a boundary at the head\'s 1,000th commit skips hotspot', async (t) => {
  const skips = await repoHotspotSkips(t, HISTORY_WINDOW);
  assert.deepEqual(skips.map((w) => w.reason), ['shallow']);
  assert.ok(skips[0].message.includes('git fetch --deepen=2'), skips[0].message);
});

test('at repo scope, a boundary past the head\'s window skips nothing', async (t) => {
  assert.deepEqual(await repoHotspotSkips(t, HISTORY_WINDOW + 1), []);
});

test('a skipped history check changes no ok: a shallow clone passes and fails exactly where the full clone does', async (t) => {
  const origin = historyRepo(t, shortHistory());
  for (const change of [PAIR_CHANGE, FAILING_CHANGE]) {
    const full = await repoOn(cloneOf(t, origin), change);
    const shallow = await repoOn(cloneOf(t, origin, '--depth', '1'), change);
    assert.equal(skipWarnings(shallow).length, 1, 'the shallow clone skips hotspot');
    assert.equal(shallow.ok, full.ok, JSON.stringify(Object.keys(change)));
  }
});

// ------------------------------------------------------------------------------------------------------- partial and unreadable

test('a partial clone skips hotspot with reason partial and fails nothing', async (t) => {
  const origin = historyRepo(t, shortHistory());
  git(origin, 'config', 'uploadpack.allowFilter', 'true');
  const result = await repoOn(cloneOf(t, origin, '--filter=blob:none'));
  assertHotspotSkipped(result.warnings, 'partial', ['partial'], 'a partial clone');
  assert.equal(result.ok, true);
});

// The repository's objects unpacked one to a file, and the one `rev` names removed.
function dropObject(t, dir, rev) {
  const id = git(dir, 'rev-parse', rev);
  git(dir, 'config', 'gc.auto', '0');
  const packDir = path.join(dir, '.git', 'objects', 'pack');
  const held = tempDir(t, 'somi-window-pack-');
  for (const pack of fs.readdirSync(packDir).filter((f) => f.endsWith('.pack'))) fs.renameSync(path.join(packDir, pack), path.join(held, pack));
  for (const rest of fs.readdirSync(packDir)) fs.rmSync(path.join(packDir, rest));
  for (const pack of fs.readdirSync(held)) execFileSync('git', ['unpack-objects', '-q'], { cwd: dir, env: GIT_ENV, input: fs.readFileSync(path.join(held, pack)) });
  fs.rmSync(path.join(dir, '.git', 'objects', id.slice(0, 2), id.slice(2)));
}

test('a commit or tree missing from the window skips hotspot with reason unreadable, and says which fetch restores it', async (t) => {
  for (const missing of ['HEAD~5', 'HEAD~5^{tree}']) {
    const dir = historyRepo(t, shortHistory());
    dropObject(t, dir, missing);
    const result = await repoOn(dir);
    assertHotspotSkipped(result.warnings, 'unreadable', ['missing or unreadable', 'git fetch'], missing);
    assert.equal(result.ok, true, missing);
  }
});

// ---------------------------------------------------------------------------------------------------------------- the reasons

const START = 'export function base(a) {\n  return a + 1;\n}\n';
const GROWN = `${START}export function more(a) {\n  if (a) {\n    return 1;\n  }\n  return 0;\n}\n`;
const staleLcov = 'TN:\nSF:src/one.js\nDA:1,1\nDA:6,0\nend_of_record\n';

// Writes coverage reports for src/one.js dated before the change, so the gate skips them as stale.
function staleReports(dir, names) {
  const old = new Date('2020-01-01T00:00:00Z');
  for (const name of names) {
    writeFiles(dir, { [name]: staleLcov });
    fs.utimesSync(path.join(dir, name), old, old);
  }
}

test('each skipped-check warning carries its reason from the fixed set, and keeps its rule, name and message', async (t) => {
  const rows = [
    { reason: 'shallow', names: ['hotspot'], run: () => repoOn(cloneOf(t, historyRepo(t, shortHistory()), '--depth', '1')) },
    { reason: 'coverage-report', names: ['uncovered-added-lines'], run: () => { const dir = makeRepo(t, { 'src/one.js': START, '.gitignore': '.somi\n' }); staleReports(dir, ['coverage/lcov.info']); return gateOn(dir, { 'src/one.js': GROWN }); } },
  ];
  for (const { reason, names, run } of rows) {
    const skips = skipWarnings(await run());
    assert.deepEqual([...new Set(skips.map((w) => w.name))].sort(), [...names].sort(), reason);
    for (const w of skips) {
      assert.ok(SKIP_REASONS.includes(w.reason), `${reason}: ${JSON.stringify(w)}`);
      assert.equal(w.reason, reason);
      assert.equal(typeof w.message, 'string');
      assert.ok(w.message.length > 0);
    }
  }
  assert.equal(readHistory(makeRepo(t, { 'src/one.js': START }), EMPTY_TREE).reason, 'no-history', 'no commit to read from');
});

// ------------------------------------------------------------------------------------------------------------------ MCP coverage

function startServer(t, dir) {
  const child = spawn(process.execPath, [path.join(REPO, 'scripts', 'somi-mcp.mjs')], { env: { ...process.env, CLAUDE_PROJECT_DIR: dir, SOMI_GLOBAL_CONFIG: '', SOMI_CLOCK: '2026-01-02T00:00:00Z' }, stdio: ['pipe', 'pipe', 'inherit'] });
  t.after(() => child.kill());
  const waiting = new Map();
  child.on('exit', () => { for (const resolve of waiting.values()) resolve({ error: { code: 'exited' } }); });
  createInterface({ input: child.stdout }).on('line', (line) => { const msg = JSON.parse(line); waiting.get(msg.id)?.(msg); });
  let id = 0;
  return (method, params) => new Promise((resolve) => {
    id += 1;
    waiting.set(id, resolve);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
}

// somi_quality's result on `dir` as it stands, at pr scope unless `args` names another.
async function mcpQuality(t, dir, args = {}) {
  const rpc = startServer(t, dir);
  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {} });
  const r = await rpc('tools/call', { name: 'somi_quality', arguments: args });
  assert.equal(r.result?.isError, undefined, JSON.stringify(r));
  return JSON.parse(r.result.content[0].text);
}

const entryShape = (entry) => Object.keys(entry).sort();

test('somi_quality reports coverage complete with nothing skipped when every check ran', async (t) => {
  const dir = cloneOf(t, historyRepo(t, shortHistory()));
  writeFiles(dir, PAIR_CHANGE);
  const r = await mcpQuality(t, dir);
  assert.deepEqual(r.coverage, { complete: true, skipped: [] });
  assert.equal(r.complete, undefined, 'the top-level complete is not set');
});

test('somi_quality lists the skipped hotspot once in the repo report\'s coverage, and leaves ok and the top-level complete alone', async (t) => {
  const dir = cloneOf(t, historyRepo(t, longHistory()), '--depth', '500');
  writeFiles(dir, PAIR_CHANGE);
  assert.deepEqual((await mcpQuality(t, dir)).coverage, { complete: true, skipped: [] }, 'a pull request reads no history');
  const r = await mcpQuality(t, dir, { scope: 'repo' });
  assert.equal(r.coverage.complete, false);
  assert.deepEqual(r.coverage.skipped.map((s) => [s.check, s.reason]), [['hotspot', 'shallow']]);
  for (const s of r.coverage.skipped) {
    assert.deepEqual(entryShape(s), ['check', 'message', 'reason']);
    assert.ok(s.message.includes('git fetch --deepen=502'), s.message);
  }
  assert.equal(r.ok, true);
  assert.equal(r.complete, undefined);
});

test('somi_quality lists a check skipped for two coverage reports once', async (t) => {
  const dir = makeRepo(t, { 'src/one.js': START, '.gitignore': '.somi\n' });
  staleReports(dir, ['coverage/lcov.info', 'lcov.info']);
  writeFiles(dir, { 'src/one.js': GROWN });
  const r = await mcpQuality(t, dir);
  assert.equal(r.coverage.complete, false);
  assert.deepEqual(r.coverage.skipped.map((s) => [s.check, s.reason]), [['uncovered-added-lines', 'coverage-report']]);
  assert.equal(r.ok, true);
});

test('an empty comparison on a shallow clone keeps the top-level complete false, and its coverage skips nothing', async (t) => {
  const dir = cloneOf(t, historyRepo(t, shortHistory()), '--depth', '1');
  const r = await mcpQuality(t, dir);
  assert.equal(r.complete, false);
  assert.deepEqual(r.coverage, { complete: true, skipped: [] });
});

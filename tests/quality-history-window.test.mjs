// The history checks on a shallow checkout. `hotspot` and `co-change` read a window of up to 1,000 commits back from the commit the
// history is read from, and run whenever no commit in that window is a shallow boundary: a checkout that is shallow somewhere else, or
// that was cloned shallow and deepened, is enough. When the window is cut short, missing or unreadable, both are skipped, fail nothing,
// and say why with a reason from a fixed set. The somi_quality MCP result reports the same as `coverage`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { qualityGate } from '../scripts/lib/quality/gate.mjs';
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
const HISTORY_CHECKS = ['co-change', 'hotspot'];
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

// The gate's result at pr scope for `change` written over `from`, the repository's last commit unless named.
async function gateOn(dir, change, from = git(dir, 'rev-parse', 'HEAD')) {
  writeFiles(dir, change);
  const tree = snapshotTree(dir);
  return qualityGate(dir, { from, to: tree, limits: limitsFor('pr'), mode: 'project', scope: 'pr', now: CLOCK, repoFiles: listFiles(dir, tree), forbid: [] });
}

const times = (n, make) => Array.from({ length: n }, (_, i) => make(i));
const jsValue = (i) => `export const v = ${i};\n`;
const fillerFile = (k) => `src/filler${String(k).padStart(3, '0')}.js`;
const fillers = (n, files, from = 0) => times(n, (i) => ({ [fillerFile((from + i) % files)]: jsValue(from + i + 1) }));
const pairs = (a, b, n) => times(n, (i) => ({ [a]: jsValue(i + 1), [b]: jsValue(i + 1) }));
const firstCommit = (files) => ({ 'README.md': 'fixture\n', ...Object.fromEntries(times(files, (k) => [fillerFile(k), jsValue(0)])) });

// 50 commits: a.js always changed with b.js, so a change to a.js alone gives a co-change finding.
const SHORT_HISTORY_COMMITS = 50;
const shortHistory = () => [firstCommit(10), ...pairs('src/a.js', 'src/b.js', 8), ...fillers(SHORT_HISTORY_COMMITS - 9, 10)];
// 1,101 commits: 100 old ones past the window, then the pairs and the fillers that fill the last 1,000.
const longHistory = () => [firstCommit(10), ...fillers(100, 10), ...pairs('src/a.js', 'src/b.js', 8), ...fillers(HISTORY_WINDOW - 8, 10, 100)];
const PAIR_CHANGE = { 'src/a.js': jsValue(999) };
const FAILING_CHANGE = { 'src/app.js': 'export const pick = (a, b, c, d, e, f) => [a, b, c, d, e, f];\n' };

const findings = (result) => [...result.violations, ...result.warnings];
const historyFindings = (result) => findings(result).filter((f) => HISTORY_CHECKS.includes(f.rule));
const skipWarnings = (result) => result.warnings.filter((w) => w.rule === 'check-skipped');
const skipReasons = (result) => Object.fromEntries(skipWarnings(result).map((w) => [w.name, w.reason]));
const historySkips = (result) => skipWarnings(result).filter((w) => HISTORY_CHECKS.includes(w.name));

// Asserts both history checks were skipped with `reason`, each message saying every text in `mustSay`.
function assertHistorySkipped(warnings, reason, mustSay, label) {
  const skips = warnings.filter((w) => w.rule === 'check-skipped' && HISTORY_CHECKS.includes(w.name));
  assert.deepEqual(skips.map((w) => [w.name, w.reason]).sort(), HISTORY_CHECKS.map((name) => [name, reason]), label);
  for (const w of skips) assert.ok(mustSay.every((text) => w.message.includes(text)), `${label}: ${w.message}`);
}

// ---------------------------------------------------------------------------------------------------------------- the window

test('a shallow clone whose 1,000-commit window holds no boundary runs both checks with the full clone\'s findings', async (t) => {
  const origin = historyRepo(t, longHistory());
  const full = await gateOn(cloneOf(t, origin), PAIR_CHANGE);
  assert.ok(historyFindings(full).some((f) => f.rule === 'co-change' && JSON.stringify(f).includes('src/b.js')), 'the full clone gives the finding');
  const result = await gateOn(cloneOf(t, origin, '--depth', String(HISTORY_WINDOW + 1)), PAIR_CHANGE);
  assert.deepEqual(historySkips(result), [], 'nothing is skipped');
  assert.deepEqual(historyFindings(result), historyFindings(full), 'the findings are the full clone\'s');
});

test('a shallow clone with a boundary in its 1,000-commit window skips both checks with the deepen count, and fails nothing', async (t) => {
  const origin = historyRepo(t, longHistory());
  const rows = [{ depth: 1, deepen: 1001 }, { depth: 500, deepen: 502 }, { depth: HISTORY_WINDOW, deepen: 2 }];
  for (const { depth, deepen } of rows) {
    const result = await gateOn(cloneOf(t, origin, '--depth', String(depth)), PAIR_CHANGE);
    assert.deepEqual(historyFindings(result), [], `depth ${depth}: no history finding`);
    assertHistorySkipped(result.warnings, 'shallow', ['at least', `git fetch --deepen=${deepen}`], `depth ${depth}`);
    assert.equal(result.ok, true, `depth ${depth}: the skip fails nothing`);
  }
});

test('a complete history shorter than 1,000 commits runs both checks, full, deepened past its root, or shallow only on an unrelated branch', async (t) => {
  const origin = historyRepo(t, shortHistory());
  const tree = git(origin, 'rev-parse', 'HEAD^{tree}');
  const side = git(origin, 'commit-tree', tree, '-m', 'side root');
  git(origin, 'update-ref', 'refs/heads/side', git(origin, 'commit-tree', tree, '-p', side, '-m', 'side tip'));
  const full = await gateOn(cloneOf(t, origin), PAIR_CHANGE);
  assert.ok(historyFindings(full).some((f) => f.rule === 'co-change'), 'the full clone gives the finding');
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
    const result = await gateOn(clone, PAIR_CHANGE);
    assert.deepEqual(historySkips(result), [], `${row.name}: nothing is skipped`);
    assert.deepEqual(historyFindings(result), historyFindings(full), `${row.name}: the findings are the full clone's`);
  }
});

// The CLI's warnings for a pull request whose base is five commits behind its head, in a clone `depthFromBase` deep counted from the
// base. Counted from the head, the boundary is past the window at both depths the tests use.
function mergeBaseWarnings(t, depthFromBase) {
  const origin = historyRepo(t, longHistory());
  const head = git(origin, 'rev-parse', 'HEAD');
  const base = git(origin, 'rev-parse', 'HEAD~5');
  const r = somi(cloneOf(t, origin, '--depth', String(depthFromBase + 5)), ['quality', `--base=${base}`, `--head=${head}`]);
  assert.ok(r.json, `depth ${depthFromBase}: ${r.stderr}`);
  return r.json.warnings;
}

test('with --base and --head, a boundary at the merge base\'s 1,000th commit skips both checks', (t) => {
  assertHistorySkipped(mergeBaseWarnings(t, HISTORY_WINDOW), 'shallow', ['git fetch --deepen=2'], 'depth 1,000 from the base');
});

test('with --base and --head, a boundary past the merge base\'s window skips nothing', (t) => {
  const skips = mergeBaseWarnings(t, HISTORY_WINDOW + 1).filter((w) => w.rule === 'check-skipped' && HISTORY_CHECKS.includes(w.name));
  assert.deepEqual(skips, [], 'depth 1,001 from the base');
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
    const full = await gateOn(cloneOf(t, origin), change);
    const shallow = await gateOn(cloneOf(t, origin, '--depth', '1'), change);
    assert.equal(historySkips(shallow).length, 2, 'the shallow clone skips both checks');
    assert.equal(shallow.ok, full.ok, JSON.stringify(Object.keys(change)));
  }
});

// ------------------------------------------------------------------------------------------------------- partial and unreadable

test('a partial clone skips both checks with reason partial and fails nothing', async (t) => {
  const origin = historyRepo(t, shortHistory());
  git(origin, 'config', 'uploadpack.allowFilter', 'true');
  const result = await gateOn(cloneOf(t, origin, '--filter=blob:none'), PAIR_CHANGE);
  assert.deepEqual(historyFindings(result), []);
  assert.deepEqual(skipReasons(result), { hotspot: 'partial', 'co-change': 'partial' });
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

test('a commit or tree missing from the window skips both checks with reason unreadable, and says which fetch restores it', async (t) => {
  for (const missing of ['HEAD~5', 'HEAD~5^{tree}']) {
    const dir = historyRepo(t, shortHistory());
    dropObject(t, dir, missing);
    const result = await gateOn(dir, PAIR_CHANGE);
    assert.deepEqual(historyFindings(result), [], `${missing}: never a complete result`);
    assertHistorySkipped(result.warnings, 'unreadable', ['missing or unreadable', 'git fetch'], missing);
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
    { reason: 'shallow', names: HISTORY_CHECKS, run: () => gateOn(cloneOf(t, historyRepo(t, shortHistory()), '--depth', '1'), PAIR_CHANGE) },
    { reason: 'no-history', names: HISTORY_CHECKS, run: () => gateOn(makeRepo(t, { 'src/one.js': START, '.gitignore': '.somi\n' }), { 'src/one.js': GROWN }, EMPTY_TREE) },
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

// somi_quality's result at pr scope on `dir` as it stands.
async function mcpQuality(t, dir) {
  const rpc = startServer(t, dir);
  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {} });
  const r = await rpc('tools/call', { name: 'somi_quality', arguments: {} });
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

test('somi_quality lists each skipped history check once in coverage, and leaves ok and the top-level complete alone', async (t) => {
  const dir = cloneOf(t, historyRepo(t, longHistory()), '--depth', '500');
  writeFiles(dir, PAIR_CHANGE);
  const r = await mcpQuality(t, dir);
  assert.equal(r.coverage.complete, false);
  assert.deepEqual(r.coverage.skipped.map((s) => [s.check, s.reason]).sort(), [['co-change', 'shallow'], ['hotspot', 'shallow']]);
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

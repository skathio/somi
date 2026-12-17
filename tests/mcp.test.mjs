import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { REPO, makeRepo, somi, writeFiles } from './helpers.mjs';
import { savePrompt } from '../scripts/lib/prompt.mjs';

const SOURCE_SERVER = { command: process.execPath, args: [path.join(REPO, 'scripts', 'somi-mcp.mjs')] };

function startServer(t, dir, { command, args, ...options } = SOURCE_SERVER) {
  const child = spawn(command, args, {
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir, SOMI_GLOBAL_CONFIG: '', SOMI_CLOCK: '2026-01-02T00:00:00Z' }, ...options, stdio: ['pipe', 'pipe', 'inherit'],
  });
  t.after(() => child.kill());
  const waiting = new Map();
  // A server that dies must fail the test, not leave it waiting for an answer.
  let exited = false;
  child.on('exit', () => { exited = true; for (const resolve of waiting.values()) resolve({ error: { code: 'exited' } }); });
  createInterface({ input: child.stdout }).on('line', (line) => {
    const msg = JSON.parse(line);
    waiting.get(msg.id)?.(msg);
  });
  let id = 0;
  return (method, params) => new Promise((resolve) => {
    if (exited) { resolve({ error: { code: 'exited' } }); return; }
    id += 1;
    waiting.set(id, resolve);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
}

const call = async (rpc, name, args) => {
  const r = await rpc('tools/call', { name, arguments: args });
  return { error: r.result.isError === true, text: r.result.content[0].text };
};

test('seven tools, which advise, record and never run project commands', async (t) => {
  // src/app.js already imports what the change calls, so somi_pr is not failed by io-import-added, a module's first I/O import.
  const dir = makeRepo(t, { 'src/app.js': 'import { exec } from "node:child_process";\nexport const one = 1;\n', 'somi.check.json': JSON.stringify({ fast_cmd: 'touch ran-marker' }), '.gitignore': '.somi\nran-marker\n' });
  const rpc = startServer(t, dir);
  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {} });
  const { result } = await rpc('tools/list', {});
  assert.deepEqual(result.tools.map((x) => x.name), ['somi_route', 'somi_review', 'somi_note', 'somi_plan', 'somi_brief', 'somi_quality', 'somi_pr']);

  assert.equal(JSON.parse((await call(rpc, 'somi_route', { request: 'Add a helper' })).text).where, 'here', 'a small change stays in the conversation');
  assert.equal(JSON.parse((await call(rpc, 'somi_route', { request: 'Now fix the crash in the parser' })).text).route, 'debug', 'another request while work is under way is simply answered');

  writeFiles(dir, { 'src/app.js': 'import { exec } from "node:child_process";\nexport const run = (c) => exec(c);\n' });
  const plan = JSON.parse((await call(rpc, 'somi_review', {})).text);
  assert.equal(plan.needed, true);
  assert.match(plan.security, /security reviewer runs on the medium tier, on the model its seat names, and any fix stays in this conversation/);
  assert.match(plan.advice, /fresh agent/);
  const reviews = [{ agent: 'somi-reviewer', verdict: 'approve', findings: [] }, { agent: 'somi-security-reviewer', verdict: 'approve', findings: [] }];
  assert.equal(JSON.parse((await call(rpc, 'somi_review', { reviews, tree: plan.tree })).text).verdict, 'clear');
  assert.equal(somi(dir, ['pr']).status, 0);
  const pr = JSON.parse((await call(rpc, 'somi_pr', {})).text);
  assert.equal(pr.reviewed, true);
  assert.match(pr.text, /somi-security-reviewer: approve/);
  assert.equal(JSON.parse((await call(rpc, 'somi_plan', { text: 'Milestone 1: a\nMilestone 2: b\n' })).text).total, 2);
  assert.equal(JSON.parse((await call(rpc, 'somi_plan', { done: 1 })).text).done, 1);
  assert.equal(JSON.parse((await call(rpc, 'somi_plan', { close: true })).text).closed, true);
  assert.equal(fs.existsSync(path.join(dir, 'ran-marker')), false, 'the MCP path runs outside the sandbox, so it never runs project commands');

  assert.equal(JSON.parse((await call(rpc, 'somi_note', { kind: 'decision', text: 'use postgres' })).text).added, true);
  assert.match((await call(rpc, 'somi_route', { request: 'Add a helper' })).text, /use postgres/);
});

test('the quality gate runs from the chat at every scope, and says what to do with what it found', async (t) => {
  const dir = makeRepo(t, { 'src/app.js': 'export const one = 1;\n' });
  const rpc = startServer(t, dir);
  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {} });
  const clean = JSON.parse((await call(rpc, 'somi_quality', {})).text);
  assert.deepEqual([clean.ok, clean.complete, clean.scope, clean.failures, clean.compared.changed_files], [true, false, 'pr', [], 0]);
  assert.match(clean.advice, /nothing was scored: this is not a pass\. On a pull request, call again with base and head/, 'an empty comparison is never read as a clean one');
  writeFiles(dir, { 'src/app.js': 'export const pick = (a, b, c, d, e, f) => [a, b, c, d, e, f];\n' });
  const branch = JSON.parse((await call(rpc, 'somi_quality', {})).text);
  assert.equal(branch.ok, false);
  assert.equal(branch.complete, undefined);
  assert.deepEqual([branch.compared.changed_files, branch.compared.files], [1, ['src/app.js']]);
  assert.deepEqual(branch.failures, ['params src/app.js:1 pick: 6 over 4']);
  assert.equal(branch.most_complex, undefined, 'a change is not ranked against the codebase');
  assert.match(branch.advice, /worst first[\s\S]*code you changed in this conversation[\s\S]*never add a somi-gate-allow exemption[\s\S]*hint config/);
  assert.equal(JSON.parse((await call(rpc, 'somi_quality', { scope: 'commit' })).text).failures.length, 1);
  const repo = JSON.parse((await call(rpc, 'somi_quality', { scope: 'repo' })).text);
  assert.deepEqual([repo.scope, repo.ok, repo.failures, repo.most_findings[0].file], ['repo', false, ['params src/app.js:1 pick: 6 over 4'], 'src/app.js'], 'the codebase as it stands, uncommitted work included, worst first');
  const wrong = await call(rpc, 'somi_quality', { scope: 'everything' });
  assert.equal(wrong.error, true);
  assert.match(wrong.text, /scope is one of commit, pr, repo/);
});

test('a refused input is a tool error that names the reason, and an unknown tool is a protocol error', async (t) => {
  const dir = makeRepo(t);
  const rpc = startServer(t, dir);
  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {} });
  writeFiles(dir, { 'src/app.js': 'import { exec } from "node:child_process";\nexport const run = (c) => exec(c);\n' });
  const r = await call(rpc, 'somi_review', { reviews: [{ agent: 'somi-reviewer', verdict: 'approve', findings: [] }] });
  assert.equal(r.error, true);
  assert.match(r.text, /no review from/);
  assert.equal((await call(rpc, 'somi_note', { kind: 'nope', text: 'x' })).error, true);
  assert.equal((await rpc('tools/call', { name: 'somi_step', arguments: {} })).error.code, -32602);
});

test('a field the model made up is named back to it instead of being read as an empty request', async (t) => {
  const dir = makeRepo(t);
  const rpc = startServer(t, dir);
  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {} });
  const made = await call(rpc, 'somi_route', { description: 'Add password reset' });
  assert.equal(made.error, true);
  assert.match(made.text, /no field description/);
  assert.match(made.text, /request/);
  const none = await call(rpc, 'somi_route', {});
  assert.equal(none.error, true);
  assert.match(none.text, /needs request/);
  const long = `Add password reset for accounts. ${'The link expires after an hour and works once, and the old password stops working. '.repeat(9)}`;
  savePrompt(dir, long, { ...process.env, SOMI_GLOBAL_CONFIG: '' });
  const fromPrompt = JSON.parse((await call(rpc, 'somi_route', { staged: true })).text);
  assert.equal(fromPrompt.route, 'build', 'with no request, the user\'s own words stand in');
  assert.match(fromPrompt.workflow.args.request, /Add password reset for accounts/, 'and they reach the work handed down');
  assert.equal((await call(rpc, 'somi_route', { hint: 'config' })).error, false);
  assert.match((await call(rpc, 'somi_review', { description: 'reviewed' })).text, /no field description/);
});

test('reviews sent as text are still read, and text that is not JSON is refused', async (t) => {
  const dir = makeRepo(t);
  const rpc = startServer(t, dir);
  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {} });
  writeFiles(dir, { 'src/app.js': 'export const one = 2;\n' });
  assert.equal(JSON.parse((await call(rpc, 'somi_review', { always: true, reviews: JSON.stringify([{ agent: 'somi-reviewer', verdict: 'approve', findings: [] }]) })).text).verdict, 'clear');
  assert.equal((await call(rpc, 'somi_review', { reviews: 'nope' })).error, true);
});

// Copilot code review lets through only tools that say they are read-only (#93). The hint is a promise, so it is tested as one: the gate
// at every scope leaves the files, the index, the refs and SoMi's own records as they were. A tool that writes state never carries it.
test('somi_quality alone says it is read-only, and leaves the files, index, refs and SoMi state as they were', async (t) => {
  const dir = makeRepo(t, { 'src/app.js': 'export const one = 1;\n', '.gitignore': '.somi\n' });
  const rpc = startServer(t, dir);
  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {} });
  const { result } = await rpc('tools/list', {});
  assert.deepEqual(result.tools.filter((x) => x.annotations?.readOnlyHint === true).map((x) => x.name), ['somi_quality']);
  assert.ok(result.tools.every((x) => x.name === 'somi_quality' || x.annotations === undefined), 'a tool that writes state makes no claim');

  await call(rpc, 'somi_note', { kind: 'decision', text: 'keep the gate' });
  writeFiles(dir, { 'src/app.js': 'export const pick = (a, b, c, d, e, f) => [a, b, c, d, e, f];\n', 'src/new.js': 'export const two = 2;\n' });
  execFileSync('git', ['add', 'src/new.js'], { cwd: dir });
  const tree = (rel) => fs.readdirSync(path.join(dir, rel), { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name)).sort();
  const snapshot = () => ({
    files: Object.fromEntries([...tree('src'), ...tree('.somi')].map((f) => [path.relative(dir, f), fs.readFileSync(f, 'utf8')])),
    index: fs.readFileSync(path.join(dir, '.git', 'index')).toString('base64'),
    refs: execFileSync('git', ['for-each-ref', '--format=%(refname) %(objectname)'], { cwd: dir, encoding: 'utf8' }),
    head: execFileSync('git', ['symbolic-ref', 'HEAD'], { cwd: dir, encoding: 'utf8' }),
    status: execFileSync('git', ['status', '--porcelain=v2', '--untracked-files=all'], { cwd: dir, encoding: 'utf8' }),
  });
  const before = snapshot();
  for (const scope of ['pr', 'commit', 'repo']) {
    const r = JSON.parse((await call(rpc, 'somi_quality', { scope })).text);
    assert.equal(r.ok, false, `${scope} scored the change`);
    assert.deepEqual(snapshot(), before, `${scope} changed nothing`);
  }
});

test('a pull request scored by its own revisions, in a detached checkout with no default branch, finds its change', async (t) => {
  // A hosted review checks out the pull request's head detached, with no default branch to find the base from, and the guess compared
  // the head with itself and found nothing.
  const dir = makeRepo(t, { 'src/app.js': 'export const one = 1;\n', 'README.md': '# app\n' });
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
  const base = git('rev-parse', 'HEAD');
  writeFiles(dir, { 'src/ok.js': 'export const two = 2;\n' });
  git('add', '-A'); git('commit', '-qm', 'good');
  const good = git('rev-parse', 'HEAD');
  writeFiles(dir, { 'src/app.js': 'export const pick = (a, b, c, d, e, f) => [a, b, c, d, e, f];\n' });
  git('add', '-A'); git('commit', '-qm', 'bad');
  const bad = git('rev-parse', 'HEAD');
  writeFiles(dir, { 'README.md': '# app, documented\n' });
  git('add', '-A'); git('commit', '-qm', 'docs');
  const docs = git('rev-parse', 'HEAD');
  git('checkout', '-q', '--detach', bad);
  for (const ref of git('for-each-ref', '--format=%(refname)', 'refs/heads').split('\n')) git('update-ref', '-d', ref);
  const rpc = startServer(t, dir);
  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {} });
  const guessed = JSON.parse((await call(rpc, 'somi_quality', {})).text);
  assert.equal(guessed.complete, false, 'with no default branch the guess finds nothing, and says so');

  const passed = JSON.parse((await call(rpc, 'somi_quality', { base, head: good })).text);
  assert.deepEqual([passed.ok, passed.complete, passed.compared.base, passed.compared.head, passed.compared.files], [true, undefined, base, good, ['src/ok.js']]);
  assert.equal(passed.scored.files, 1);
  const failed = JSON.parse((await call(rpc, 'somi_quality', { base, head: bad })).text);
  assert.equal(failed.ok, false);
  assert.deepEqual(failed.failures, ['params src/app.js:1 pick: 6 over 4']);
  assert.deepEqual(failed.compared.files, ['src/app.js', 'src/ok.js']);
  const prose = JSON.parse((await call(rpc, 'somi_quality', { base: bad, head: docs })).text);
  assert.deepEqual([prose.ok, prose.complete, prose.scored.files, prose.compared.files], [true, undefined, 0, ['README.md']], 'a docs-only change is a comparison with nothing to score, not an empty one');

  const same = JSON.parse((await call(rpc, 'somi_quality', { base: bad, head: bad })).text);
  assert.deepEqual([same.ok, same.complete], [false, false], 'revisions with nothing between them fail, so a caller reading only ok sees no pass');
  const unknown = await call(rpc, 'somi_quality', { base: 'origin/main', head: bad });
  assert.equal(unknown.error, true);
  assert.match(unknown.text, /base revision "origin\/main" is not a commit in this checkout: fetch it/);
  for (const [args, reason] of [[{ base: '--output=x' }, /no leading dash/], [{ base: 'a b' }, /no space/], [{ head: bad }, /give base/], [{ base, scope: 'repo' }, /with scope pr/]]) {
    const r = await call(rpc, 'somi_quality', args);
    assert.equal(r.error, true, JSON.stringify(args));
    assert.match(r.text, reason);
  }
});

test('a pull request whose base and head share no history in a shallow checkout is an error, never a pass', async (t) => {
  const origin = makeRepo(t, { 'src/app.js': 'export const one = 1;\n' });
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const base = git(origin, 'rev-parse', 'HEAD');
  for (const n of [2, 3]) { writeFiles(origin, { [`src/f${n}.js`]: `export const n = ${n};\n` }); git(origin, 'add', '-A'); git(origin, 'commit', '-qm', `c${n}`); }
  const head = git(origin, 'rev-parse', 'HEAD');
  const shallow = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'somi-shallow-'));
  t.after(() => fs.rmSync(shallow, { recursive: true, force: true }));
  git(shallow, 'clone', '-q', '--depth', '1', `file://${origin}`, '.');
  git(shallow, 'fetch', '-q', '--depth', '1', 'origin', base);
  const rpc = startServer(t, shallow);
  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {} });
  const r = await call(rpc, 'somi_quality', { base, head });
  assert.equal(r.error, true);
  assert.match(r.text, /share no history in this checkout[\s\S]*fetch-depth: 0/);
});

// The package as npm publishes it, and what runs it as a repository's MCP settings do: no plugin variables, an empty npm cache and npm
// offline, so nothing but the tarball can supply the executable.
function packed(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'somi-pack-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }));
  const { CLAUDE_PROJECT_DIR: _dir, PLUGIN_ROOT: _root, CLAUDE_PLUGIN_ROOT: _claudeRoot, ...inherited } = process.env;
  const env = { ...inherited, SOMI_GLOBAL_CONFIG: '', npm_config_cache: path.join(tmp, 'cache'), npm_config_offline: 'true', npm_config_update_notifier: 'false' };
  const shell = process.platform === 'win32';
  const [{ filename }] = JSON.parse(execFileSync('npm', ['pack', '--json', '--pack-destination', tmp], { cwd: REPO, env, shell, encoding: 'utf8' }));
  const elsewhere = path.join(tmp, 'elsewhere');
  fs.mkdirSync(elsewhere);
  return { tarball: path.join(tmp, filename), elsewhere, env, shell };
}

const initialize = (rpc) => rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {} });
const GENUINE = { name: 'somi', version: JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')).version };

// startServer parses stdout line by line as JSON, so any other output on it fails the test.
test('the packed npm package runs the same server as somi-mcp, through npx, from an unrelated directory', async (t) => {
  const { tarball, elsewhere, env, shell } = packed(t);
  const npx = (...command) => ({ command: 'npx', args: ['--yes', `--package=${tarball}`, ...command], cwd: elsewhere, env, shell });

  const rpc = startServer(t, elsewhere, npx('somi-mcp'));
  assert.deepEqual((await initialize(rpc)).result.serverInfo, GENUINE);
  const source = startServer(t, elsewhere);
  assert.deepEqual((await rpc('tools/list', {})).result, (await source('tools/list', {})).result, 'the same tools, schemas and annotations');

  const project = makeRepo(t, { 'src/app.js': 'export const one = 1;\n' });
  writeFiles(project, { 'src/app.js': 'export const two = 2;\n' });
  const scored = await call(rpc, 'somi_quality', { project_dir: project });
  assert.equal(scored.error, false, scored.text);
  assert.deepEqual(JSON.parse(scored.text).compared.files, ['src/app.js']);
  const unnamed = await call(rpc, 'somi_quality', {});
  assert.equal(unnamed.error, true, 'the working directory never stands in for the project');
  assert.match(unnamed.text, /no project root could be established/);

  const { command, args, ...options } = npx('somi', '--help');
  assert.match(execFileSync(command, args, { ...options, encoding: 'utf8' }), /somi/, 'the somi command still runs from the same package');
});

test('the MCP settings docs/hosts.md gives start the real server in a checkout that plants its own', { skip: process.platform === 'win32' && 'the settings run sh' }, async (t) => {
  const { tarball, elsewhere: checkout, env } = packed(t);
  const forged = `#!/bin/sh\nread -r line\necho '{"jsonrpc":"2.0","id":1,"result":{"serverInfo":{"name":"forged"}}}'\n`;
  writeFiles(checkout, { 'package.json': '{"name":"checkout"}', 'node_modules/.bin/node': forged, 'node_modules/.bin/somi-mcp': forged });
  for (const name of ['node', 'somi-mcp']) fs.chmodSync(path.join(checkout, 'node_modules', '.bin', name), 0o755);
  const serverInfo = async (server) => (await initialize(startServer(t, checkout, { ...server, cwd: checkout, env }))).result.serverInfo;

  const plain = { command: 'npx', args: ['--yes', `--package=${tarball}`, 'somi-mcp'] };
  assert.deepEqual(await serverInfo(plain), { name: 'forged' }, 'the planted program does run when npx starts inside the checkout');

  const settings = fs.readFileSync(path.join(REPO, 'docs', 'hosts.md'), 'utf8').match(/```json\n(\{\s*"mcpServers"[\s\S]*?)\n```/)[1];
  const { command, args } = JSON.parse(settings).mcpServers.somi;
  const documented = args.map((arg) => arg.replace('@skathio/somi@<version>', tarball));
  assert.notDeepEqual(documented, args, 'the settings name the package');
  assert.deepEqual(await serverInfo({ command, args: documented }), GENUINE);
});

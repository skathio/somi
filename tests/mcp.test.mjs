import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { REPO, makeRepo, somi, writeFiles } from './helpers.mjs';
import { savePrompt } from '../scripts/lib/prompt.mjs';

function startServer(t, dir) {
  const child = spawn(process.execPath, [path.join(REPO, 'scripts', 'somi-mcp.mjs')], {
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir, SOMI_GLOBAL_CONFIG: '', SOMI_CLOCK: '2026-01-02T00:00:00Z' }, stdio: ['pipe', 'pipe', 'inherit'],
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
  assert.match(plan.security, /security reviewer runs on the high tier, on the model its seat names, and any fix stays in this conversation/);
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
  assert.deepEqual([clean.ok, clean.scope, clean.failures], [true, 'pr', []]);
  assert.match(clean.advice, /within the limits/);
  writeFiles(dir, { 'src/app.js': 'export const pick = (a, b, c, d, e, f) => [a, b, c, d, e, f];\n' });
  const branch = JSON.parse((await call(rpc, 'somi_quality', {})).text);
  assert.equal(branch.ok, false);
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

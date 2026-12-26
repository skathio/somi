// Checks of the lean harness against the request, clause by clause, where the first build left a gap.
// 1. Work routed with sensitive true puts the security reviewer on high, and changes nothing about what fires a review: a sensitive
//    change with no security signal gets no security reviewer it would not have had.
// 2. A request line that no milestone covers goes to the last milestone, also when the plan gave no line numbers at all.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { REPO, makeRepo, somi, writeFiles } from './helpers.mjs';
import { advise } from '../scripts/lib/advisor.mjs';
import { recordReviews, reviewPlan, sensitiveReviewPlan } from '../scripts/lib/reviews.mjs';
import { ASKED_SECURITY_REVIEW } from '../scripts/lib/workflows.mjs';
import { resolveSpawn } from '../scripts/lib/tiers.mjs';
import { commandsIn } from './lean-deliver-harness.mjs';

const SECURITY_REVIEWER = 'somi:somi-security-reviewer';
const CODE_REVIEWER = 'somi:somi-reviewer';
const env = { ...process.env, SOMI_GLOBAL_CONFIG: '' };
const ctxFor = (root) => ({ root, env, config: {}, configLayers: [{}, {}], host: 'claude', now: () => '2026-01-02T00:00:00Z' });
const SINK = { 'src/app.js': 'import { exec } from "node:child_process";\nexport const run = (cmd) => exec(cmd);\n' };
const WEAKENED = { 'test/a.test.js': 'test.skip("a", () => assert(true));\n' };
const BASE = { 'src/app.js': 'export const one = 1;\n', 'test/a.test.js': 'test("a", () => assert(true));\n', '.gitignore': '.somi\n' };
const agentsOf = (plan) => plan.reviewers.map((r) => r.agent);

test('reviewPlan with sensitive true names the same reviewers as without it, so sensitive work fires no review of its own', (t) => {
  for (const [name, change, agents] of [['a weakened test', WEAKENED, [CODE_REVIEWER]], ['a new export', { 'src/app.js': 'export const one = 1;\nexport const two = 2;\n' }, []]]) {
    const ctx = ctxFor(makeRepo(t, BASE));
    writeFiles(ctx.root, change);
    assert.deepEqual(agentsOf(sensitiveReviewPlan(ctx, { sensitive: true })), agents, name);
    assert.deepEqual(agentsOf(reviewPlan(ctx, {})), agents, `${name}, without sensitive`);
  }
});

test('reviewPlan with sensitive true seats a security reviewer the diff calls for on high, with the words the tier hook keeps on high', (t) => {
  const ctx = ctxFor(makeRepo(t, BASE));
  writeFiles(ctx.root, SINK);
  const seat = sensitiveReviewPlan(ctx, { sensitive: true }).reviewers.find((r) => r.agent === SECURITY_REVIEWER);
  assert.equal(seat?.tier, 'high');
  assert.ok(seat.brief.startsWith(ASKED_SECURITY_REVIEW));
  assert.equal(seat.model, resolveSpawn({}, 'claude', 'high').model, 'the model of the high tier, not the medium one');
  assert.equal(reviewPlan(ctx, {}).reviewers.find((r) => r.agent === SECURITY_REVIEWER)?.tier, 'medium', 'without it, medium');
  for (const wrong of ['yes', 1, null]) assert.equal(sensitiveReviewPlan(ctx, { sensitive: wrong }).reviewers.find((r) => r.agent === SECURITY_REVIEWER)?.tier, 'medium', String(wrong));
});

test('somi review --sensitive raises the tier and adds no reviewer', (t) => {
  const dir = makeRepo(t, BASE);
  writeFiles(dir, WEAKENED);
  const plain = somi(dir, ['review', '--sensitive']);
  assert.equal(plain.status, 0, plain.stderr);
  assert.deepEqual(agentsOf(plain.json), [CODE_REVIEWER]);
  writeFiles(dir, SINK);
  const sink = somi(dir, ['review', '--sensitive']);
  assert.equal(sink.json.reviewers.find((r) => r.agent === SECURITY_REVIEWER)?.tier, 'high');
});

test('sensitive work done here is told to call somi_review with sensitive true, not to ask for a security review it may not need', (t) => {
  const ctx = ctxFor(makeRepo(t));
  const { advice } = advise(ctx, { request: 'Add password reset', sensitive: true });
  assert.match(advice, /call somi_review with sensitive true/);
  assert.doesNotMatch(advice, /security true/);
});

function startServer(t, dir) {
  const child = spawn(process.execPath, [path.join(REPO, 'scripts', 'somi-mcp.mjs')], { env: { ...process.env, CLAUDE_PROJECT_DIR: dir, SOMI_GLOBAL_CONFIG: '', SOMI_CLOCK: '2026-01-02T00:00:00Z' }, stdio: ['pipe', 'pipe', 'inherit'] });
  t.after(() => child.kill());
  const waiting = new Map();
  createInterface({ input: child.stdout }).on('line', (line) => { const msg = JSON.parse(line); waiting.get(msg.id)?.(msg); });
  let id = 0;
  return (name, args) => new Promise((resolve) => {
    id += 1;
    waiting.set(id, (msg) => resolve(JSON.parse(msg.result.content[0].text)));
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } })}\n`);
  });
}

test('somi_review takes sensitive: true raises the security reviewer to high, any other value leaves it on medium, and neither adds a reviewer', async (t) => {
  const dir = makeRepo(t, BASE);
  writeFiles(dir, SINK);
  const call = startServer(t, dir);
  const tierOf = (plan) => plan.reviewers.find((r) => r.agent === SECURITY_REVIEWER)?.tier;
  assert.equal(tierOf(await call('somi_review', { sensitive: true })), 'high');
  for (const wrong of ['true', 1]) assert.equal(tierOf(await call('somi_review', { sensitive: wrong })), 'medium', String(wrong));
  assert.equal(tierOf(await call('somi_review', {})), 'medium');
});

// The staged workflow, against stand-ins for the host's agent() and pipeline().
const WORKFLOW_SOURCE = fs.readFileSync(path.join(REPO, 'workflows', 'deliver-stages.js'), 'utf8').replace(/^export const meta/m, 'const meta');
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

async function runWorkflow(args, milestones, planned = {}) {
  const calls = [];
  const agent = async (prompt, opts = {}) => {
    calls.push({ prompt: String(prompt), ...opts });
    const props = opts.schema?.properties ?? {};
    if (props.ran) { const listed = commandsIn(String(prompt)); return { ran: listed.map(() => ({ exit: 0 })) }; }
    if (props.needed) return { needed: false, reviewers: [] };
    if (props.milestones) return { milestones, files: [], test_command: 'npm test', ...planned };
    if (props.status) return { status: 'done', summary: 'built', left: [], tests_command: 'node --test t.mjs' };
    return null;
  };
  const pipeline = async (items, fn) => Promise.all(items.map((item, i) => fn(item, item, i)));
  const value = await new AsyncFunction('agent', 'pipeline', 'parallel', 'phase', 'log', 'args', WORKFLOW_SOURCE)(agent, pipeline, async () => [], () => {}, () => {}, { models: {}, cli: 'somi', ...args });
  return { calls, value };
}

test('a sensitive staged run asks the review plan with --sensitive, which raises the tier without adding a reviewer', async () => {
  const { calls } = await runWorkflow({ request: 'Add a thing', sensitive: true }, [{ title: 'Only', scope: 'All.' }]);
  const asked = calls.find((c) => c.schema?.properties?.needed);
  assert.match(asked.prompt, /`somi review --staged --sensitive`/);
  assert.doesNotMatch(asked.prompt, /--security/);
});

test('the review plan comes from a relay that runs only somi review, never from a check that runs the project\'s tests', async () => {
  const { calls } = await runWorkflow({ request: 'Add a thing' }, [{ title: 'Only', scope: 'All.' }]);
  const checks = calls.filter((c) => c.schema?.properties?.ran);
  assert.ok(checks.length > 0);
  for (const c of checks) {
    assert.doesNotMatch(c.prompt, /somi review/, 'test output a cloned repository prints could steer the plan');
    assert.equal(c.schema.properties.review, undefined, 'a check returns no review plan');
  }
  const asked = calls.filter((c) => c.schema?.properties?.needed);
  assert.equal(asked.length, 1);
  assert.match(asked[0].prompt, /`somi review --staged`.*Run nothing else/s);
  assert.ok(calls.indexOf(asked[0]) > calls.indexOf(checks.at(-1)), 'asked after the check passed, of the tree it left');
});

test('one agent writes every milestone\'s tests before any build, told to change no source file, and each build is told to make them pass', async () => {
  const { calls } = await runWorkflow({ request: 'Add a thing' }, [{ title: 'First', scope: 'One.' }, { title: 'Second', scope: 'Two.' }]);
  const writes = (c) => Boolean(c.schema?.properties?.each);
  const steps = calls.filter((c) => writes(c) || c.schema?.properties?.status).map((c) => (writes(c) ? 'tests' : 'build'));
  assert.deepEqual(steps, ['tests', 'build', 'build']);
  const writer = calls.find(writes);
  assert.ok(writer.prompt.includes('1. First') && writer.prompt.includes('2. Second'), 'the writer sees every milestone');
  assert.match(writer.prompt, /change no source file/);
  assert.match(writer.prompt, /left out, of the wrong type, and at and just past each limit/);
});

test('with milestones that list no line numbers, every request line goes to the last milestone, and none to the others', async () => {
  const unlisted = 'Log every read of the report.';
  const { calls, value } = await runWorkflow({ request: `Add the table.\n${unlisted}` }, [{ title: 'First', scope: 'The table.' }, { title: 'Second', scope: 'The page.' }]);
  const builds = calls.filter((c) => c.schema?.properties?.status);
  const inScope = (c) => c.prompt.split('in no milestone')[1] ?? '';
  assert.ok(!inScope(builds[0]).includes(unlisted), 'the first milestone does not get it');
  assert.ok(inScope(builds[1]).includes(unlisted), 'the last milestone gets it');
  assert.deepEqual(value.uncovered_lines, ['Add the table.', unlisted]);
});

test('a request line the plan defers is not added, even when no milestone lists line numbers', async () => {
  const { value } = await runWorkflow({ request: 'Add the table.\nLater: a chart.' }, [{ title: 'First', scope: 'The table.' }, { title: 'Second', scope: 'More.' }], { deferred_lines: [2] });
  assert.deepEqual(value.uncovered_lines, ['Add the table.']);
});

// Defences that only add protection, against a fake host whose answers each test chooses. A step is known by a field its schema has.
const KIND_BY_FIELD = { ran: 'check', milestones: 'plan', status: 'build', verdict: 'review', needed: 'review plan' };
async function runScripted(args, answer) {
  const calls = [];
  const agent = async (prompt, opts = {}) => {
    const call = { prompt: String(prompt), ...opts };
    calls.push(call);
    const props = opts.schema?.properties ?? {};
    const kind = Object.entries(KIND_BY_FIELD).find(([field]) => props[field])?.[1] ?? 'other';
    return answer(kind, call, calls);
  };
  const pipeline = async (items, fn) => Promise.all(items.map((item, i) => fn(item, item, i)));
  const value = await new AsyncFunction('agent', 'pipeline', 'parallel', 'phase', 'log', 'args', WORKFLOW_SOURCE)(agent, pipeline, async () => [], () => {}, () => {}, { cli: 'somi', ...args });
  return { calls, value };
}
const passing = (call) => ({ ran: commandsIn(call.prompt).map(() => ({ exit: 0 })) });
const ONE = [{ title: 'Only', scope: 'All.' }];
const plainAnswer = (kind, call, review = { needed: false, reviewers: [] }) => ({ check: () => passing(call), 'review plan': () => review, plan: () => ({ milestones: ONE, files: [], test_command: 'npm test' }), build: () => ({ status: 'done', summary: 'built', left: [], tests_command: 'node --test t.mjs' }) })[kind]?.() ?? null;
const BOUNDARY_MAJOR = { severity: 'Major', boundary: true, file: 'src/app.js', line: 2, claim: 'runs a shell command from input', evidence: 'exec(cmd)' };

test('the re-review after a boundary Major drops the medium model when no high model is configured', async () => {
  const seat = { agent: SECURITY_REVIEWER, tier: 'medium', model: 'm', brief: 'Review it.' };
  let reviewsRun = 0;
  const { calls, value } = await runScripted({ request: 'Add a thing', models: { medium: 'm' } }, (kind, call) => {
    if (kind !== 'review') return plainAnswer(kind, call, { needed: true, reviewers: [seat] });
    reviewsRun += 1;
    return reviewsRun === 1 ? { verdict: 'request-changes', findings: [BOUNDARY_MAJOR] } : { verdict: 'approve', findings: [] };
  });
  const reviews = calls.filter((c) => c.schema?.properties?.verdict);
  assert.equal(reviews.length, 2);
  assert.equal(reviews[0].model, 'm');
  assert.notEqual(reviews[1].model, 'm', 'the high re-review does not run on the medium model');
  assert.match(reviews[1].prompt, /^The user asked for this security review\./);
  assert.equal(value.status, 'done');
});

test('a resumed checkpoint whose test command breaks the line runs no part of it in the final check', async () => {
  const resume = { milestones: ONE, next: 1, done: [{ title: 'Only', ok: true, tests_command: 'npm test\nrm x', summary: 'built' }], test_command: 'npm test' };
  const { calls } = await runScripted({ request: 'Add a thing', resume }, (kind, call) => plainAnswer(kind, call));
  const checks = calls.filter((c) => c.schema?.properties?.ran);
  assert.ok(checks.length > 0);
  for (const c of checks) assert.doesNotMatch(c.prompt, /rm x/);
  for (const wrong of [42, null, ['npm test']]) {
    const odd = { ...resume, done: [{ title: 'Only', ok: true, tests_command: wrong, summary: 7 }] };
    const run = await runScripted({ request: 'Add a thing', resume: odd }, (kind, call) => plainAnswer(kind, call));
    assert.equal(run.value.status, 'done', String(wrong));
  }
});

test('a check with no test command to run fails closed', async () => {
  const untested = { plan: { milestones: ONE, files: [], test_command: 'cd app\nnpm test' }, build: { status: 'done', summary: 'built', left: [], tests_command: '  ' } };
  const { value } = await runScripted({ request: 'Add a thing' }, (kind, call) => untested[kind] ?? plainAnswer(kind, call));
  assert.equal(value.status, 'needs-attention');
  assert.match(value.checks.failures.join('\n'), /no test command was given/);
  const withSuite = await runScripted({ request: 'Add a thing' }, (kind, call) => (kind === 'build' ? { status: 'done', summary: 'built', left: [], tests_command: '' } : plainAnswer(kind, call)));
  assert.equal(withSuite.value.status, 'done', 'the suite alone is a test command');
});

test('notes and decisions from the first review survive a fix pass, and a fix still open is not listed as fixed', async () => {
  const seat = { agent: CODE_REVIEWER, tier: 'medium', brief: 'Review it.' };
  const blocker = { severity: 'Blocker', file: 'src/app.js', line: 1, claim: 'breaks the build' };
  const minors = [{ severity: 'Minor', file: 'src/app.js', line: 3, claim: 'name is vague' }, { severity: 'Minor', file: 'src/b.js', line: 4, claim: 'comment is stale' }];
  const said = 'Keep the old flag working for every caller.';
  const asked = { severity: 'Major', boundary: true, file: 'src/app.js', line: 5, claim: 'the old flag stays', evidence: 'flag()', objects_to_requested: 'keep the old flag working' };
  const rerun = async (second) => {
    let n = 0;
    return runScripted({ request: 'Add a thing', said }, (kind, call) => {
      if (kind !== 'review') return plainAnswer(kind, call, { needed: true, reviewers: [seat] });
      n += 1;
      return n === 1 ? { verdict: 'request-changes', findings: [blocker, ...minors, asked] } : second;
    });
  };
  const fixed = await rerun({ verdict: 'approve-with-comments', findings: [minors[0]] });
  assert.equal(fixed.value.status, 'done');
  assert.equal(fixed.value.notes.length, 2, 'both Minors, the repeated one once');
  assert.ok(fixed.value.notes.some((l) => l.includes('comment is stale')));
  assert.equal(fixed.value.review_fixes.length, 1);
  assert.equal(fixed.value.needs_decision.length, 1, 'the decision the first review raised');
  const still = await rerun({ verdict: 'request-changes', findings: [blocker] });
  assert.equal(still.value.status, 'needs-attention');
  assert.deepEqual(still.value.review_fixes, [], 'a finding still open is not a fix');
  assert.equal(still.value.notes.length, 2);
});

test('ROUTE_NAMES lists each route once', async () => {
  const { ROUTE_NAMES } = await import('../scripts/lib/routes.mjs');
  assert.equal(new Set(ROUTE_NAMES).size, ROUTE_NAMES.length);
  for (const name of ['answer', 'build', 'brief', 'pause']) assert.ok(ROUTE_NAMES.includes(name), name);
});

test('the documented ship bar for the lean workflow keeps the condition on the security tasks', () => {
  const read = (file) => fs.readFileSync(path.join(REPO, file), 'utf8');
  const bar = read('docs/ARCHITECTURE.md').split('\n').find((l) => l.includes('the lean workflow ships only under a bar'));
  assert.match(bar, /no loss on the security tasks against 5\.9\.0/);
  const unreleased = read('CHANGELOG.md').split(/^## /m).find((s) => s.startsWith('[6.0.0]'));
  assert.match(unreleased, /no loss on the security tasks against 5\.9\.0/);
});

test('a review recorded on medium does not answer a sensitive request for the same tree, and one recorded as sensitive does', (t) => {
  const ctx = ctxFor(makeRepo(t, BASE));
  writeFiles(ctx.root, SINK);
  const clean = [{ agent: 'somi-security-reviewer', verdict: 'approve', findings: [] }];
  recordReviews(ctx, { reviews: clean });
  assert.equal(reviewPlan(ctx, {}).needed, false, 'the medium review covers a plain request');
  const sensitive = sensitiveReviewPlan(ctx, { sensitive: true });
  assert.equal(sensitive.needed, true);
  assert.equal(sensitive.reviewers.find((r) => r.agent === SECURITY_REVIEWER)?.tier, 'high');
  recordReviews(ctx, { reviews: clean, sensitive: true });
  assert.equal(sensitiveReviewPlan(ctx, { sensitive: true }).needed, false, 'the sensitive review covers it, so it is not asked for again');
});

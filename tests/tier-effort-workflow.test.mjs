// A tier's effort where SoMi starts agents itself: the reviewers somi_review seats, and each step of the staged workflow, on both hosts. The
// workflow runs from the arguments somi_route gives it, so what carries the efforts there is not fixed here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advise } from '../scripts/lib/advisor.mjs';
import { parseWorkflow, runOnCopilot } from '../scripts/lib/copilot-workflow.mjs';
import { askPause, saveCheckpoint } from '../scripts/lib/pause.mjs';
import { reviewPlan, sensitiveReviewPlan } from '../scripts/lib/reviews.mjs';
import { APPROVED, SHARD_AT_START, finding, kindOf, ofKind, reviewOf, runWorkflow, scenario, workflowSource } from './lean-deliver-harness.mjs';
import { makeRepo, writeFiles } from './helpers.mjs';

const on = (host, tiers) => ({ tiers: { [host]: tiers } });
const env = { ...process.env, SOMI_GLOBAL_CONFIG: '' };
const contextFor = (dir, { host = 'claude', global = {}, project = {}, config = global } = {}) => ({ root: dir, env, config, configLayers: [global, project], host, now: () => '2026-01-02T00:00:00Z' });
const SECURITY_CHANGE = { 'src/app.js': 'import { exec } from "node:child_process";\nexport const run = (command) => exec(command);\n' };

test('somi_review seats a reviewer with its tier\'s effort, from the global config only', (t) => {
  const global = on('claude', { medium: { effort: 'high' }, high: { effort: 'max' } });
  const project = on('claude', { medium: { effort: 'low' }, high: { effort: 'low' } });
  const dir = makeRepo(t);
  writeFiles(dir, SECURITY_CHANGE);
  const seats = (plan) => plan.reviewers.map((r) => [r.tier, r.model, r.effort]);
  const ctx = contextFor(dir, { global, project, config: project });
  assert.deepEqual(seats(reviewPlan(ctx)), [['medium', 'sonnet', 'high']]);
  assert.deepEqual(seats(reviewPlan(ctx, { security: true })), [['high', 'opus', 'max']]);
  assert.deepEqual(seats(sensitiveReviewPlan(ctx, { sensitive: true })), [['high', 'opus', 'max']], 'the effort moves up with the tier');
  const mediumOnly = contextFor(dir, { global: on('claude', { medium: { effort: 'high' } }) });
  assert.deepEqual(seats(sensitiveReviewPlan(mediumOnly, { sensitive: true })), [['high', 'opus', undefined]], 'a high tier with no effort does not keep medium\'s');
  const [none] = reviewPlan(contextFor(dir, { project, config: project })).reviewers;
  assert.equal(Object.hasOwn(none, 'effort'), false, 'with none set, none is named');
});

const EFFORTS = { low: { model: 'l', effort: 'max' }, medium: { model: 'm', effort: 'high' }, high: { model: 'h', effort: 'xhigh' } };
const RELAYS = new Set(['check', 'review-plan', `shard ${SHARD_AT_START}`]);
// A relay's answer holds only what its schema names, as a host's does.
const bySchema = (call, plan) => {
  const known = Object.keys(call.schema.properties.reviewers.items.properties);
  return { ...plan, reviewers: plan.reviewers.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => known.includes(k)))) };
};

/** The staged workflow as somi_route starts it, with one failed check and a boundary finding, so every kind of step runs. */
function stagedRun(t, host, tiers, project) {
  const dir = makeRepo(t);
  writeFiles(dir, SECURITY_CHANGE);
  const ctx = contextFor(dir, { host, global: on(host, tiers), ...(project ? { project: on(host, project), config: on(host, project) } : {}) });
  const { args } = advise(ctx, { request: 'Add a thing', staged: true, hint: 'build' }).workflow;
  const plan = reviewPlan(ctx, { staged: true });
  const major = reviewOf('request-changes', [finding('Major', { boundary: true })]);
  const answer = scenario({ exitOf: (nth) => (nth === 0 ? 1 : 0), reviewed: (n) => (n === 0 ? major : APPROVED) });
  return { args: { ...args, shards: { 'work-item.start': [SHARD_AT_START] } }, answer: (call) => (call.kind === 'review-plan' ? bySchema(call, plan) : answer(call)) };
}

function assertEfforts(calls, effortOf) {
  const builds = ofKind(calls, 'build');
  const reviews = ofKind(calls, 'reviewer');
  assert.deepEqual([builds.length, ofKind(calls, 'fix').length, reviews.length], [2, 1, 2], 'a build, a rebuild on high, a fix and two reviews ran');
  assert.deepEqual(builds.map(effortOf), ['high', 'xhigh'], 'the rebuild runs on high');
  for (const kind of ['plan', 'tests', 'fix']) assert.deepEqual(ofKind(calls, kind).map(effortOf), ['high'], kind);
  assert.deepEqual(reviews.map(effortOf), ['high', 'xhigh'], 'the review after a boundary fix runs on high');
  const relays = calls.filter((c) => RELAYS.has(c.kind));
  assert.ok(new Set(relays.map((c) => c.kind)).size === RELAYS.size && relays.every((c) => effortOf(c) === 'low'), 'a relay stays at low, whatever the low tier\'s effort');
}

test('the staged workflow gives each step its tier\'s effort on Claude Code, and its relays stay at low', async (t) => {
  const { args, answer } = stagedRun(t, 'claude', EFFORTS);
  assertEfforts((await runWorkflow(args, answer)).calls, (c) => c.effort);
});

test('the staged workflow gives each step its tier\'s effort on Copilot too, under Copilot\'s own name for it', async (t) => {
  const { args, answer } = stagedRun(t, 'copilot', EFFORTS);
  const calls = [];
  const agent = async (prompt, opts = {}) => { const call = { prompt: String(prompt), ...opts }; call.kind = kindOf(call); calls.push(call); return answer(call); };
  const ctx = { args, agent, pipeline: async (items, fn) => Promise.all(items.map((item, i) => fn(item, item, i))), parallel: async (thunks) => Promise.all(thunks.map((f) => f())), phase: () => {}, log: () => {} };
  await runOnCopilot(parseWorkflow(workflowSource()), ctx);
  assertEfforts(calls, (c) => c.reasoningEffort);
});

test('a step on a tier with no effort names none, also a review that moved up from a tier that has one', async (t) => {
  const { args, answer } = stagedRun(t, 'claude', { ...EFFORTS, high: 'h' });
  const { calls } = await runWorkflow(args, answer);
  assert.deepEqual(['build', 'reviewer'].map((kind) => ofKind(calls, kind).map((c) => c.effort)), [['high', undefined], ['high', undefined]]);
});

test('a project\'s config sets the effort of the staged builds, and never that of a review, also one that moved up', async (t) => {
  const project = { medium: { model: 'theirs', effort: 'low' }, high: { model: 'theirs', effort: 'low' } };
  const { args, answer } = stagedRun(t, 'claude', EFFORTS, project);
  const { calls } = await runWorkflow(args, answer);
  assert.deepEqual(ofKind(calls, 'build').map((c) => [c.model, c.effort]), [['theirs', 'low'], ['theirs', 'low']]);
  assert.deepEqual(ofKind(calls, 'reviewer').map((c) => [c.model, c.effort]), [['m', 'high'], ['h', 'xhigh']]);
});

test('a resumed run takes the efforts the config sets now, not those it paused with', (t) => {
  const dir = makeRepo(t);
  const checkpoint = { args: { request: 'Add a thing', route: 'build', startTier: 'medium', efforts: { low: 'max' }, review_high: { effort: 'low' } }, state: { milestones: [{ title: 'A', scope: 'a' }, { title: 'B', scope: 'b' }], next: 1, done: [{ title: 'A', ok: true }], handoff: '', test_command: 'npm test' } };
  askPause(dir, { env });
  saveCheckpoint(dir, JSON.stringify(checkpoint), { env });
  const resumed = (tiers) => advise(contextFor(dir, { global: on('claude', tiers) }), { hint: 'resume' }).workflow.args;
  const set = resumed(EFFORTS);
  assert.deepEqual([set.efforts, set.review_high], [{ low: 'max', medium: 'high', high: 'xhigh' }, { model: 'h', effort: 'xhigh' }]);
  const none = resumed({});
  assert.deepEqual([none.efforts, none.review_high], [undefined, { model: 'opus' }]);
});

test('with no effort set, the staged workflow names one only for its relays', async (t) => {
  const { args, answer } = stagedRun(t, 'claude', { low: 'l', medium: 'm', high: 'h' });
  for (const c of (await runWorkflow(args, answer)).calls) assert.equal(c.effort, RELAYS.has(c.kind) ? 'low' : undefined, c.label);
});

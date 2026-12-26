// How a security-sensitive request and a fix of a blocking boundary finding reach the security reviewer on high: somi_route's
// sensitive flag goes into the staged workflow's args and into the advice for work done here, and the workflow's re-review carries
// the words the tier hook keeps on high.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, makeRepo } from './helpers.mjs';
import { advise } from '../scripts/lib/advisor.mjs';
import { ASKED_SECURITY_REVIEW, securityReviewTier } from '../scripts/lib/workflows.mjs';
import { commandsIn } from './lean-deliver-harness.mjs';

const env = { ...process.env, SOMI_GLOBAL_CONFIG: '' };
const makeCtx = (dir) => ({ root: dir, env, config: {}, configLayers: [{}], host: 'claude', now: () => '2026-01-02T00:00:00Z' });
const SECURITY_REVIEWER = 'somi:somi-security-reviewer';
const CODE_REVIEWER = 'somi:somi-reviewer';

test('only a true flag or an exact high raises the tier; anything else of the wrong type stays medium', () => {
  const rows = [
    ['asked as a string', {}, { asked: 'yes' }],
    ['sensitive as a number', {}, { sensitive: 1 }],
    ['the tier in capitals', { project: { review: { security_tier: 'HIGH' } } }, {}],
    ['the user\'s own config sets low', { global: { review: { security_tier: 'low' } } }, {}],
    ['review is not an object', { global: { review: 'high' } }, {}],
    ['layers given as null', { global: null, project: null }, {}],
  ];
  for (const [name, layers, opts] of rows) assert.equal(securityReviewTier(layers, opts), 'medium', name);
});

test('somi_route with sensitive true starts the staged workflow with sensitive set, and with it false otherwise', (t) => {
  const ctx = makeCtx(makeRepo(t));
  assert.equal(advise(ctx, { request: 'Add an export of all orders as CSV', staged: true, sensitive: true }).workflow.args.sensitive, true);
  assert.equal(advise(ctx, { request: 'Add an export of all orders as CSV', staged: true }).workflow.args.sensitive, false);
  assert.equal(advise(ctx, { request: 'Add an export of all orders as CSV', staged: true, sensitive: 'yes' }).workflow.args.sensitive, false, 'only true counts');
});

test('sensitive work done here is told to ask somi_review for the security reviewer', (t) => {
  const ctx = makeCtx(makeRepo(t));
  assert.match(advise(ctx, { request: 'Add password reset', sensitive: true }).advice, /security-sensitive: when it is done, call somi_review with sensitive true/);
  assert.doesNotMatch(advise(ctx, { request: 'Add password reset' }).advice, /security-sensitive/);
  assert.doesNotMatch(advise(ctx, { request: 'What does the parser do?', sensitive: true }).advice, /security-sensitive/, 'a question has no review');
});

// The staged workflow, run against stand-ins for the host's agent() and pipeline().
const WORKFLOW_SOURCE = fs.readFileSync(path.join(REPO, 'workflows', 'deliver-stages.js'), 'utf8').replace(/^export const meta/m, 'const meta');
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const MODELS = { low: 'm-low', medium: 'm-medium', high: 'm-high' };
const FOUND = { severity: 'Major', boundary: true, file: 'src/a.js', line: 3, claim: 'any caller reads another record', evidence: 'id=2 returns record 2' };

async function runWorkflow({ seats, firstReview, sensitive }) {
  const commands = [];
  const reviewers = [];
  const answers = [firstReview];
  const plan = { needed: true, tree: 't', reviewers: seats };
  const agent = async (prompt, opts = {}) => {
    const props = opts.schema?.properties ?? {};
    if (opts.agentType) { reviewers.push({ agent: opts.agentType, model: opts.model, brief: String(prompt) }); return answers.shift() ?? { verdict: 'approve', findings: [] }; }
    if (props.ran) { const listed = commandsIn(String(prompt)); commands.push(...listed); return { ran: listed.map(() => ({ exit: 0 })) }; }
    if (props.needed) { commands.push(String(prompt).match(/`([^`]+)`/)[1]); return plan; }
    if (props.milestones) return { milestones: [{ title: 'Only', scope: 'All.' }], files: [], test_command: 'npm test' };
    if (props.status) return { status: 'done', summary: 'built', left: [], tests_command: 'node --test t.mjs' };
    return null;
  };
  const pipeline = async (items, fn) => Promise.all(items.map((item, i) => fn(item, item, i)));
  const args = { request: 'Add a thing', models: MODELS, cli: 'somi', ...(sensitive === undefined ? {} : { sensitive }) };
  await new AsyncFunction('agent', 'pipeline', 'parallel', 'phase', 'log', 'args', WORKFLOW_SOURCE)(agent, pipeline, async () => [], () => {}, () => {}, args);
  return { commands, reviewers };
}

const onMedium = (agent) => ({ agent, tier: 'medium', model: MODELS.medium, brief: 'Review the diff.' });
const changes = (findings) => ({ verdict: 'request-changes', findings });

test('a sensitive run asks for the review plan with --sensitive, and any other run without it', async () => {
  const seats = [onMedium(CODE_REVIEWER)];
  const approve = { verdict: 'approve', findings: [] };
  assert.ok((await runWorkflow({ seats, firstReview: approve, sensitive: true })).commands.includes('somi review --staged --sensitive'));
  for (const sensitive of [undefined, false, 'yes']) {
    const { commands } = await runWorkflow({ seats, firstReview: approve, sensitive });
    assert.ok(commands.includes('somi review --staged') && !commands.includes('somi review --staged --sensitive'), String(sensitive));
  }
});

test('the climbed re-review carries the words the tier hook keeps on high', async () => {
  const { reviewers } = await runWorkflow({ seats: [onMedium(SECURITY_REVIEWER)], firstReview: changes([FOUND]) });
  assert.equal(reviewers[1].model, MODELS.high);
  assert.ok(reviewers[1].brief.startsWith(ASKED_SECURITY_REVIEW), 'the workflow copies the marker word for word');
  assert.ok(!reviewers[0].brief.startsWith(ASKED_SECURITY_REVIEW));
});

test('only the security reviewer climbs, only after a boundary Major found on medium that blocks', async () => {
  const rows = [
    ['a boundary Major found by the code reviewer climbs the security reviewer', [onMedium(CODE_REVIEWER), onMedium(SECURITY_REVIEWER)], changes([FOUND]), [MODELS.medium, MODELS.medium, MODELS.medium, MODELS.high]],
    ['found on high, nothing climbs further', [{ ...onMedium(SECURITY_REVIEWER), tier: 'high', model: MODELS.high }], changes([FOUND]), [MODELS.high, MODELS.high]],
    ['a boundary Major with no evidence blocks nothing and is not re-reviewed', [onMedium(SECURITY_REVIEWER)], changes([{ ...FOUND, evidence: undefined }]), [MODELS.medium]],
  ];
  for (const [name, seats, firstReview, models] of rows) {
    const { reviewers } = await runWorkflow({ seats, firstReview });
    assert.deepEqual(reviewers.map((r) => r.model), models, name);
  }
});

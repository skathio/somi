// The security reviewer runs on medium by default, and on high only when the user asked for a security review, when the work was routed
// as sensitive, when the user's own config or the project's config sets review.security_tier to high, and for the re-review that
// follows a fix of a blocking boundary Major found on medium. A project's config cannot lower it. What fires a review, who reviews,
// MAX_PASSES, what blocks and what somi pr refuses stay as they were.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, makeRepo, somi, writeFiles } from './helpers.mjs';
import { MAX_PASSES, isBlocking } from '../scripts/lib/policy.mjs';
import { reviewPlan } from '../scripts/lib/reviews.mjs';
import { RECORDED_ONLY, REVIEW_SIGNALS, SECURITY_SIGNALS } from '../scripts/lib/signals.mjs';
import { ASKED_SECURITY_REVIEW, securityReviewTier, tierForReviewer } from '../scripts/lib/workflows.mjs';
import { commandsIn } from './lean-deliver-harness.mjs';

const SECURITY_REVIEWER = 'somi:somi-security-reviewer';
const CODE_REVIEWER = 'somi:somi-reviewer';
const HIGH = { review: { security_tier: 'high' } };
const MEDIUM = { review: { security_tier: 'medium' } };
const LOW = { review: { security_tier: 'low' } };
const NO_GLOBAL_CONFIG_ENV = { ...process.env, SOMI_GLOBAL_CONFIG: '' };
const SINK_CHANGE = { 'src/app.js': 'import { exec } from "node:child_process";\nexport const run = (cmd) => exec(cmd);\n' };

test('securityReviewTier is medium by default and high in exactly the cases the user named; a project cannot lower it', () => {
  const rows = [
    ['no config and nothing asked', {}, {}, 'medium'],
    ['asked and sensitive both false', {}, { asked: false, sensitive: false }, 'medium'],
    ['the user asked for a security review', {}, { asked: true }, 'high'],
    ['somi_route was called with sensitive true', {}, { sensitive: true }, 'high'],
    ['the user\'s own config sets high', { global: HIGH }, {}, 'high'],
    ['the project\'s config sets high', { project: HIGH }, {}, 'high'],
    ['the user\'s own config high and the project\'s medium', { global: HIGH, project: MEDIUM }, {}, 'high'],
    ['the user\'s own config medium and the project\'s high', { global: MEDIUM, project: HIGH }, {}, 'high'],
    ['the project\'s medium and no user setting', { project: MEDIUM }, {}, 'medium'],
    ['the user\'s own config medium', { global: MEDIUM }, {}, 'medium'],
    ['the project\'s config tries low', { project: LOW }, {}, 'medium'],
    ['the project\'s low under the user\'s high', { global: HIGH, project: LOW }, {}, 'high'],
    ['the project\'s medium when the user asked', { project: MEDIUM }, { asked: true }, 'high'],
    ['the project\'s medium on sensitive work', { project: MEDIUM }, { sensitive: true }, 'high'],
  ];
  for (const [name, layers, opts, tier] of rows) assert.equal(securityReviewTier(layers, opts), tier, name);
  assert.equal(securityReviewTier(), 'medium', 'called with nothing at all');
});

test('the tier hook\'s reading of the security reviewer is medium by default and high when the user asked', () => {
  assert.equal(tierForReviewer(SECURITY_REVIEWER), 'medium');
  assert.equal(tierForReviewer(SECURITY_REVIEWER, {}, { asked: true }), 'high');
  assert.equal(tierForReviewer(SECURITY_REVIEWER, { project: HIGH }), 'high');
  assert.equal(tierForReviewer(CODE_REVIEWER), 'medium', 'the code reviewer is unchanged');
});

const reviewCtx = (t, layers) => ({ root: makeRepo(t), env: NO_GLOBAL_CONFIG_ENV, config: layers[0] ?? {}, configLayers: layers, host: 'claude', now: () => '2026-01-02T00:00:00Z' });
function securitySeat(t, layers, opts = {}) {
  const ctx = reviewCtx(t, layers);
  writeFiles(ctx.root, SINK_CHANGE);
  return reviewPlan(ctx, opts).reviewers.find((r) => r.agent === SECURITY_REVIEWER);
}

test('somi_review seats the security reviewer on medium by default, and on high when the user or the project config raises it', (t) => {
  const rows = [
    ['no config', [{}, {}], {}, 'medium'],
    ['the project\'s medium', [{}, MEDIUM], {}, 'medium'],
    ['the project\'s high', [{}, HIGH], {}, 'high'],
    ['the user\'s own high and the project\'s medium', [HIGH, MEDIUM], {}, 'high'],
    ['the project\'s low', [{}, LOW], {}, 'medium'],
    ['the user asked for a security review', [{}, {}], { security: true }, 'high'],
  ];
  for (const [name, layers, opts, tier] of rows) assert.equal(securitySeat(t, layers, opts)?.tier, tier, name);
  assert.ok(securitySeat(t, [{}, {}], { security: true }).brief.startsWith(ASKED_SECURITY_REVIEW), 'an asked review still says so');
});

test('what fires a review and which reviewer each signal names are unchanged', (t) => {
  assert.equal(MAX_PASSES, 2);
  assert.deepEqual([...REVIEW_SIGNALS], ['multi-module', 'public-api', 'schema', 'tests-weakened', 'dependency', 'goldens-moved', 'large-diff', 'unreadable-diff']);
  assert.deepEqual([...RECORDED_ONLY], ['multi-module', 'public-api', 'large-diff']);
  assert.deepEqual([...SECURITY_SIGNALS], ['sink', 'secrets', 'network', 'repo-content', 'policy-file', 'sensitive-path', 'access-control', 'unreadable-diff']);
  const rows = [
    ['a sink names the security reviewer alone', { 'src/app.js': SINK_CHANGE['src/app.js'] }, [SECURITY_REVIEWER]],
    ['a weakened test names the code reviewer', { 'test/a.test.js': 'test.skip("a", () => assert(true));\n' }, [CODE_REVIEWER]],
    ['a new export alone names no reviewer', { 'src/app.js': 'export const one = 1;\nexport const two = 2;\n' }, []],
  ];
  for (const [name, change, reviewers] of rows) {
    const ctx = { ...reviewCtx(t, [{}, {}]), root: makeRepo(t, { 'src/app.js': 'export const one = 1;\n', 'test/a.test.js': 'test("a", () => assert(true));\n', '.gitignore': '.somi\n' }) };
    writeFiles(ctx.root, change);
    assert.deepEqual(reviewPlan(ctx).reviewers.map((r) => r.agent), reviewers, name);
  }
});

test('what makes a finding blocking is unchanged', () => {
  const rows = [
    ['a Blocker', { severity: 'Blocker', boundary: false, line: null, evidence: null }, true],
    ['a boundary Major with its line and evidence', { severity: 'Major', boundary: true, line: 4, evidence: 'input ../x' }, true],
    ['a boundary Major with no evidence', { severity: 'Major', boundary: true, line: 4, evidence: null }, false],
    ['a boundary Major with no line', { severity: 'Major', boundary: true, line: null, evidence: 'x' }, false],
    ['a Major on no boundary', { severity: 'Major', boundary: false, line: 4, evidence: 'x' }, false],
    ['a boundary Major the user asked for', { severity: 'Major', boundary: true, line: 4, evidence: 'x', requested: true }, false],
    ['a Minor', { severity: 'Minor', boundary: true, line: 4, evidence: 'x' }, false],
    ['a Nit', { severity: 'Nit', boundary: true, line: 4, evidence: 'x' }, false],
  ];
  for (const [name, finding, blocks] of rows) assert.equal(isBlocking(finding), blocks, name);
});

test('somi pr still refuses a change that needed a review and has none', (t) => {
  const dir = makeRepo(t, { 'src/app.js': 'import { exec } from "node:child_process";\nexport const one = 1;\n', '.gitignore': '.somi\n' });
  writeFiles(dir, SINK_CHANGE);
  const r = somi(dir, ['pr']);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /needs a review and none covers it \(sink\)/);
});

// The staged workflow, run against stand-ins for the host's agent() and pipeline(). The security reviewer is seated on medium by the
// review plan the check returns, and a fix of a blocking finding is followed by one re-review.
const WORKFLOW_SOURCE = fs.readFileSync(path.join(REPO, 'workflows', 'deliver-stages.js'), 'utf8').replace(/^export const meta/m, 'const meta');
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const TIER_MODELS = { low: 'model-of-low-tier', medium: 'model-of-medium-tier', high: 'model-of-high-tier' };
const MILESTONE_TESTS = 'node --test tests/milestone-under-test.test.mjs';
const SEATED_ON_MEDIUM = { needed: true, tree: 'tree-1', reviewers: [{ agent: SECURITY_REVIEWER, tier: 'medium', model: TIER_MODELS.medium, brief: 'Review the diff.' }] };
const APPROVED = { verdict: 'approve', findings: [] };
const FOUND = { severity: 'Major', boundary: true, file: 'src/a.js', line: 3, claim: 'any caller reads another record', evidence: 'sending id=2 returns record 2' };

function stageAnswer(call, reviewed) {
  const props = call.schema?.properties ?? {};
  if (call.agentType || call.agent) return reviewed();
  if (props.ran) return { ran: commandsIn(call.prompt).map(() => ({ exit: 0, output: 'ok' })), review: SEATED_ON_MEDIUM };
  if (props.milestones) return { milestones: [{ title: 'Only milestone', scope: 'All of it.', lines: [1] }], files: ['src/a.js'], test_command: 'npm test' };
  if (props.needed || props.reviewers) return SEATED_ON_MEDIUM;
  if (props.status) return { status: 'done', summary: 'built', left: [], tests_command: MILESTONE_TESTS };
  return null;
}

async function reviewerModels(firstReview) {
  const answers = [firstReview, APPROVED];
  const models = [];
  const agent = async (prompt, opts = {}) => {
    const call = { prompt: String(prompt), ...opts };
    if (call.agentType || call.agent) models.push(call.model);
    return stageAnswer(call, () => answers.shift() ?? APPROVED);
  };
  const pipeline = async (items, fn) => Promise.all(items.map((item, i) => fn(item, item, i)));
  const parallel = async (thunks) => Promise.all(thunks.map((f) => f()));
  const args = { request: 'Add a thing', models: TIER_MODELS, cli: 'somi', rules_file: '/fixture/rules.md', earlier_file: '/fixture/earlier.md' };
  await new AsyncFunction('agent', 'pipeline', 'parallel', 'phase', 'log', 'args', WORKFLOW_SOURCE)(agent, pipeline, parallel, () => {}, () => {}, args);
  return models;
}

test('the re-review after a fix of a blocking boundary Major found on medium runs the security reviewer on high, and no other re-review climbs', async () => {
  const rows = [
    ['a blocking boundary Major found on medium', FOUND, [TIER_MODELS.medium, TIER_MODELS.high]],
    ['a Blocker that is not a boundary Major', { ...FOUND, severity: 'Blocker', boundary: false }, [TIER_MODELS.medium, TIER_MODELS.medium]],
  ];
  for (const [name, found, models] of rows) assert.deepEqual(await reviewerModels({ verdict: 'request-changes', findings: [found] }), models, name);
});

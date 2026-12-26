// A stand-in host for the lean /somi-deliver workflow: it runs workflows/deliver-stages.js against fake agent(), pipeline() and
// parallel(), tells each stage apart by what it returns (a check reports exit codes, the plan returns milestones, a builder returns a
// status, and a reviewer is dispatched by its agent name), and answers each one from a scenario a test can override.
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './helpers.mjs';

export const WORKFLOW_PATH = path.join(REPO, 'workflows', 'deliver-stages.js');
export const workflowSource = () => fs.readFileSync(WORKFLOW_PATH, 'utf8');
export const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

export const TIER_MODELS = { low: 'model-of-low-tier', medium: 'model-of-medium-tier', high: 'model-of-high-tier' };
export const SUITE_COMMAND = 'npm run whole-suite';
export const MILESTONE_TESTS_COMMAND = 'node --test tests/milestone-under-test.test.mjs';
export const QUALITY_COMMAND_PART = 'quality --scope pr';
export const RULES_FILE = '/fixture/rules/digest.md';
export const EARLIER_FILE = '/fixture/state/earlier.md';
export const SHARD_AT_START = 'tracker:fetch-item';
export const SHARD_AFTER_REVIEW = 'forge:post-comment';
export const REVIEWER_AGENT = 'somi:somi-security-reviewer';
export const REVIEWER_BRIEF = 'Review the diff for the input it now accepts.';
export const FINDING_MARK = 'finding-claim';
export const FAILURE_MARK = 'suite: 3 assertions failed';
export const WRITER_KINDS = new Set(['build', 'fix']);

export const ONE_MILESTONE = [{ title: 'Only milestone', scope: 'Everything the request asks for.', lines: [1] }];
export const milestonesOf = (n) => Array.from({ length: n }, (_, i) => ({ title: `Milestone ${i + 1}`, scope: `Part ${i + 1}.`, lines: [1], reason: 'dependency', estimate_changed_lines: 600, files: [`src/part-${i + 1}.js`] }));
export const BUILT_DONE = { status: 'done', summary: 'built', left: [], command: MILESTONE_TESTS_COMMAND, tests_command: MILESTONE_TESTS_COMMAND, test_command: MILESTONE_TESTS_COMMAND };
export const TESTS_ENTRY = { tests_command: MILESTONE_TESTS_COMMAND, files: ['tests/milestone-under-test.test.mjs'] };
export const TESTS_WRITTEN = { each: [TESTS_ENTRY] };
export const writtenFor = (milestones) => ({ each: milestones.map(() => TESTS_ENTRY) });
export const NO_REVIEW = { needed: false, reviewers: [], tree: 'tree-1' };
export const ONE_REVIEWER = { needed: true, tree: 'tree-1', reviewers: [{ agent: REVIEWER_AGENT, brief: REVIEWER_BRIEF }] };
export const APPROVED = { verdict: 'approve', findings: [] };
export const finding = (severity, extra = {}) => ({ severity, file: 'src/a.js', line: 3, claim: `${FINDING_MARK}: ${severity} on the new input`, evidence: 'sending x=1 reads another record', ...extra });
export const reviewOf = (verdict, findings) => ({ verdict, findings });
export const BLOCKER_REVIEW = reviewOf('request-changes', [finding('Blocker')]);

export const SHARD_REFS = [SHARD_AT_START, SHARD_AFTER_REVIEW];
export const isFixCall = (call) => /fix/i.test(String(call.label ?? '')) || call.prompt.includes(FINDING_MARK);
export const KIND_RULES = [
  ['reviewer', (call) => Boolean(call.agentType || call.agent)],
  ['check', (call, props) => Boolean(props.ran)],
  ['plan', (call, props) => Boolean(props.milestones)],
  ['tests', (call, props) => Boolean(props.each)],
  ['review-plan', (call, props) => Boolean(props.needed || props.reviewers)],
  ['fix', (call, props) => Boolean(props.status) && isFixCall(call)],
  ['build', (call, props) => Boolean(props.status)],
];
export function kindOf(call) {
  const shard = SHARD_REFS.find((ref) => call.prompt.includes(ref));
  if (shard) return `shard ${shard}`;
  const props = call.schema?.properties ?? {};
  return KIND_RULES.find(([, holds]) => holds(call, props))?.[0] ?? 'other';
}

// The commands a check's `somi run` line holds, read back from their shell quotes.
export function commandsIn(prompt) {
  const line = / run -- (.+)$/m.exec(prompt)?.[1] ?? '';
  return [...line.matchAll(/'((?:[^']|'\\'')*)'/g)].map((m) => m[1].replaceAll("'\\''", "'"));
}
export function checkAnswer(call, nth, setup, counters) {
  const ran = commandsIn(call.prompt).map((command) => {
    if (/pause --status/.test(command)) return { exit: setup.paused(counters.probe++) };
    const exit = setup.exitOf(nth, command);
    return exit === 0 ? { exit, output: 'ok' } : { exit, output: setup.outputOf(nth, command) };
  });
  return setup.checkReport(nth, { ran });
}

// Each scenario answers every stage; a test overrides only the answers its rule is about.
export function scenario(overrides = {}) {
  const setup = { tests: () => writtenFor(setup.milestones), milestones: ONE_MILESTONE, exitOf: () => 0, outputOf: () => FAILURE_MARK, paused: () => 0, built: () => BUILT_DONE, fixed: () => BUILT_DONE, reviewPlan: NO_REVIEW, reviewed: () => APPROVED, checkReport: (_, report) => report, ...overrides };
  const counters = { tests: 0, check: 0, build: 0, fix: 0, reviewer: 0, probe: 0 };
  const byKind = {
    plan: () => ({ milestones: setup.milestones, files: ['src/a.js'], test_command: SUITE_COMMAND, suite_command: SUITE_COMMAND }),
    tests: (call) => setup.tests(counters.tests++, call),
    build: (call) => setup.built(counters.build++, call),
    fix: (call) => setup.fixed(counters.fix++, call),
    check: (call) => checkAnswer(call, counters.check++, setup, counters),
    'review-plan': () => setup.reviewPlan,
    reviewer: (call) => setup.reviewed(counters.reviewer++, call),
  };
  return (call) => (byKind[call.kind] ?? (() => null))(call);
}

export async function runWorkflow(args, answer) {
  const body = workflowSource().replace(/^export const meta/m, 'const meta');
  const calls = [];
  const writers = { now: 0, most: 0 };
  const agent = async (prompt, opts = {}) => {
    const call = { prompt: String(prompt), ...opts };
    call.kind = kindOf(call);
    calls.push(call);
    const writes = WRITER_KINDS.has(call.kind);
    writers.now += writes ? 1 : 0;
    writers.most = Math.max(writers.most, writers.now);
    await new Promise((resolve) => setImmediate(resolve));
    writers.now -= writes ? 1 : 0;
    return answer(call);
  };
  const pipeline = async (items, fn) => Promise.all(items.map((item, i) => fn(item, item, i)));
  const parallel = async (thunks) => Promise.all(thunks.map((f) => f()));
  const value = await new AsyncFunction('agent', 'pipeline', 'parallel', 'phase', 'log', 'args', body)(agent, pipeline, parallel, () => {}, () => {}, args);
  return { value, calls, kinds: calls.map((c) => c.kind), mostWritersAtOnce: writers.most };
}

export const baseArgs = (extra = {}) => ({ request: 'Add a thing', models: TIER_MODELS, cli: 'somi', rules_file: RULES_FILE, earlier_file: EARLIER_FILE, ...extra });
export const ofKind = (calls, kind) => calls.filter((c) => c.kind === kind);
export const countOf = (kinds, kind) => kinds.filter((k) => k === kind).length;
export const failsWhen = (pick) => (nth, command) => (pick(nth, command) ? 1 : 0);

// The lean /somi-deliver workflow: what it no longer runs, its size, pause and resume, and its shards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { REPO, somi } from './helpers.mjs';
import { PAUSED_EXIT, checkpointProblem } from '../scripts/lib/pause.mjs';
import { workflowSource, TIER_MODELS, RULES_FILE, EARLIER_FILE, SHARD_AT_START, SHARD_AFTER_REVIEW, milestonesOf, ONE_REVIEWER, APPROVED, BLOCKER_REVIEW, commandsIn, scenario, runWorkflow, baseArgs, ofKind, countOf, failsWhen } from './lean-deliver-harness.mjs';

test('no two agents write at once', async () => {
  const reviewed = (n) => (n === 0 ? BLOCKER_REVIEW : APPROVED);
  const { mostWritersAtOnce } = await runWorkflow(baseArgs(), scenario({ milestones: milestonesOf(3), reviewPlan: ONE_REVIEWER, reviewed }));
  assert.equal(mostWritersAtOnce, 1);
});

const REMOVED_STAGE_LABEL = /scout|handoff|rules|trace|close open|enumerate|harden|check decisions|safe verdicts|defence|repro/i;
test('the removed stages never run: every agent is a plan, build, check, review, fix or shard', async () => {
  const reviewed = (n) => (n === 0 ? BLOCKER_REVIEW : APPROVED);
  const args = baseArgs({ route: 'debug', shards: { 'work-item.start': [SHARD_AT_START], 'review.done': [SHARD_AFTER_REVIEW] } });
  const { calls } = await runWorkflow(args, scenario({ milestones: milestonesOf(2), reviewPlan: ONE_REVIEWER, reviewed, exitOf: failsWhen((n) => n === 0) }));
  for (const c of calls) assert.notEqual(c.kind, 'other', `an agent of no lean step: ${c.label}`);
  for (const c of calls) assert.doesNotMatch(String(c.label ?? ''), REMOVED_STAGE_LABEL);
});

test('what only the removed stages used is gone: the frozen rule files, somi rules and the architecture lens in the brief', () => {
  const text = workflowSource();
  assert.doesNotMatch(text, /rules --(keep|same|audit)/);
  assert.doesNotMatch(text, /lenses\/architecture/);
  assert.ok(!fs.existsSync(path.join(REPO, 'scripts', 'lib', 'rules-snapshot.mjs')));
  assert.doesNotMatch(somi(REPO, ['--help']).stdout, /somi rules\b/);
});

test('the workflow file is at most 250 lines and names no model', () => {
  const text = workflowSource();
  assert.ok((text.match(/\n/g) ?? []).length <= 250, `${(text.match(/\n/g) ?? []).length} lines`);
  assert.doesNotMatch(text, /\b(haiku|sonnet|opus|gpt-\d)/i);
});

test('the pause is read at each milestone\'s check, and a pause after one of two milestones returns a checkpoint somi pause --save accepts', async () => {
  const unpaused = await runWorkflow(baseArgs(), scenario({ milestones: milestonesOf(2) }));
  for (const c of ofKind(unpaused.calls, 'check').slice(0, 2)) assert.ok(commandsIn(c.prompt).some((cmd) => /pause --status/.test(cmd)));
  const { value, kinds } = await runWorkflow(baseArgs(), scenario({ milestones: milestonesOf(2), paused: (n) => (n === 0 ? PAUSED_EXIT : 0) }));
  assert.equal(value.status, 'paused');
  assert.equal(countOf(kinds, 'build'), 1, 'the pause is no failed check, and the next milestone waits');
  assert.equal(checkpointProblem(value.resume), null);
  assert.deepEqual([value.resume.state.next, value.resume.state.done.length, value.resume.state.milestones.length], [1, 1, 2]);
  assert.equal(value.resume.state.tests.length, 1, 'the next milestone\'s written tests are kept');
});

test('a run resumed from its own checkpoint writes no tests again and hands the next builder those already written', async () => {
  const waiting = { tests_command: 'node --test tests/kept.test.mjs', files: ['tests/kept.test.mjs'] };
  const state = { milestones: milestonesOf(2), next: 1, done: [{ title: 'Milestone 1', ok: true, tier: 'medium', left: [], summary: 's', tests_command: 'node --test x' }], handoff: 'h', test_command: 'node --test', deferred: [], uncovered: [], tests: [waiting] };
  const { calls, kinds } = await runWorkflow(baseArgs({ resume: state }), scenario({ milestones: milestonesOf(2) }));
  assert.equal(countOf(kinds, 'tests'), 0);
  assert.ok(ofKind(calls, 'build')[0].prompt.includes('tests/kept.test.mjs'));
});

// What 5.9.0 saved when it paused after the first of two milestones.
const CHECKPOINT_FROM_5_9_0 = {
  args: { request: 'Add reports', said: 'add reports please' },
  state: {
    milestones: [{ title: 'Schema', scope: 'Add the table.', done_when: '' }, { title: 'API', scope: 'Serve the reports.', done_when: '' }],
    next: 1,
    done: [{ title: 'Schema', ok: true, tier: 'medium', left: [], summary: 'built the table', rules: { file: 'tests/rules.test.mjs', command: 'node --test tests/rules.test.mjs', rules: ['a rule'], kept: true }, gate: { ok: true, failures: [] } }],
    handoff: 'Files likely to change: src/a.js\nTests run with: node --test', repro: null, test_command: 'node --test', deferred: [], uncovered: [], review_note: '',
  },
};
test('a checkpoint saved by 5.9.0 resumes at its next milestone, and the plan does not run', async () => {
  assert.equal(checkpointProblem(CHECKPOINT_FROM_5_9_0), null);
  const args = { ...CHECKPOINT_FROM_5_9_0.args, models: TIER_MODELS, cli: 'somi', rules_file: RULES_FILE, earlier_file: EARLIER_FILE, resume: CHECKPOINT_FROM_5_9_0.state };
  const { value, calls, kinds } = await runWorkflow(args, scenario());
  assert.equal(countOf(kinds, 'plan'), 0);
  const builds = ofKind(calls, 'build');
  assert.equal(builds.length, 1);
  assert.ok(builds[0].prompt.includes('Serve the reports.'));
  assert.equal(value.status, 'done');
});

test('shards bound to work-item.start run when the workflow starts, and those bound to review.done after its review', async () => {
  const args = baseArgs({ shards: { 'work-item.start': [SHARD_AT_START], 'review.done': [SHARD_AFTER_REVIEW] } });
  const { kinds } = await runWorkflow(args, scenario({ reviewPlan: ONE_REVIEWER }));
  assert.equal(kinds[0], `shard ${SHARD_AT_START}`);
  assert.equal(countOf(kinds, `shard ${SHARD_AT_START}`), 1);
  assert.equal(countOf(kinds, `shard ${SHARD_AFTER_REVIEW}`), 1);
  assert.ok(kinds.indexOf(`shard ${SHARD_AFTER_REVIEW}`) > kinds.lastIndexOf('reviewer'), kinds.join(', '));
});

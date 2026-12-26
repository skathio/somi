// How /somi-deliver splits work, and what it stops for before building: the rules the plan is given, the second look at a split they
// question, long jobs kept out of the build, and a request that conflicts with the project.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkpointProblem, PAUSED_EXIT } from '../scripts/lib/pause.mjs';
import { SUITE_COMMAND, baseArgs, countOf, milestonesOf, ofKind, runWorkflow, scenario } from './lean-deliver-harness.mjs';

const part = (title, extra = {}) => ({ title, scope: `${title}.`, lines: [1], reason: 'area', why: 'other code', estimate_changed_lines: 600, files: [`src/${title}.js`], ...extra });
// Answers each planning call from a list, the last one again when it runs out; every other step as the scenario does.
function planning(plans, overrides = {}) {
  const last = plans.at(-1);
  const answer = scenario({ milestones: last.milestones, ...overrides });
  let n = 0;
  return (call) => (call.kind === 'plan' ? { files: [], test_command: SUITE_COMMAND, ...(plans[n++] ?? last) } : answer(call));
}
const run = (plans, overrides) => runWorkflow(baseArgs(), planning(plans, overrides));

test('the plan is told when to split, what is never a milestone, and that their number has no limit', async () => {
  const { calls } = await run([{ milestones: milestonesOf(2) }]);
  const [plan] = ofKind(calls, 'plan');
  for (const rule of [/Start from one milestone/, /^- size: /m, /^- dependency: /m, /^- area: /m, /^- risk: /m, /^- asked: /m, /None of these is a milestone: a phase/, /try to merge each milestone with the next/, /no most and no best number/]) assert.match(plan.prompt, rule);
  assert.doesNotMatch(plan.prompt, /at most \d+/);
  const { properties } = plan.schema.properties.milestones.items;
  for (const field of ['reason', 'why', 'estimate_changed_lines', 'files', 'done_when']) assert.ok(properties[field], field);
});

test('a split the rules question gets one second look, and any other gets none', async () => {
  const same = { files: ['src/a.js', 'src/b.js', 'src/c.js'] };
  const rows = [
    ['one milestone, with no reason and small', [part('A', { reason: undefined, estimate_changed_lines: 5 })], []],
    ['two with reasons', [part('A'), part('B')], []],
    ['no reason', [part('A'), part('B', { reason: undefined })], [/^B: gives no reason/]],
    ['a reason that is none of the five', [part('A'), part('B', { reason: 'tidy' })], [/^B: gives no reason/]],
    ['just under the small size', [part('A'), part('B', { estimate_changed_lines: 199 })], [/^B: is small, at about 199/]],
    ['at the small size', [part('A'), part('B', { estimate_changed_lines: 200 })], []],
    ['no size given', [part('A'), part('B', { estimate_changed_lines: undefined })], []],
    ['mostly the same files, small enough for one builder', [part('A', { ...same, estimate_changed_lines: 500 }), part('B', { files: ['src/a.js', 'src/b.js', 'src/d.js'], estimate_changed_lines: 500 })], [/^B: works mostly on the files of the one before it, A/]],
    ['mostly the same files, too big for one builder', [part('A', { ...same, estimate_changed_lines: 501 }), part('B', { ...same, estimate_changed_lines: 500 })], []],
    ['half the same files', [part('A', { files: ['a', 'b'], estimate_changed_lines: 300 }), part('B', { files: ['b', 'c'], estimate_changed_lines: 300 })], []],
    ['a stage the user asked for', [part('A'), part('B', { reason: 'asked', estimate_changed_lines: 5 })], []],
  ];
  for (const [name, milestones, flags] of rows) {
    const { value, kinds } = await run([{ milestones }]);
    assert.equal(countOf(kinds, 'plan'), flags.length ? 2 : 1, name);
    assert.equal(value.milestone_flags.length, flags.length, name);
    flags.forEach((flag, i) => assert.match(value.milestone_flags[i], flag, name));
    assert.equal(countOf(kinds, 'build'), milestones.length, `${name}: nothing is dropped`);
    assert.equal(value.status, 'done', name);
  }
});

test('the second look is given the plan and what is questioned, and the plan it returns is the one built', async () => {
  const split = [part('A'), part('B', { estimate_changed_lines: 20 })];
  const { value, calls, kinds } = await run([{ milestones: split }, { milestones: [part('A and B')], test_command: '' }]);
  const [, again] = ofKind(calls, 'plan');
  assert.ok(again.prompt.includes('B: is small, at about 20 changed lines (the plan\'s reason: other code)'));
  assert.ok(again.prompt.includes('"title":"A"'), 'the first plan');
  assert.equal(countOf(kinds, 'build'), 1);
  assert.deepEqual([value.milestone_flags, value.milestones.map((m) => m.title)], [[], ['A and B']]);
  assert.ok(ofKind(calls, 'build')[0].prompt.includes(SUITE_COMMAND), 'the suite command the first plan ran is kept');
});

test('a second look that returns no plan leaves the first one standing', async () => {
  for (const nothing of [{ milestones: [] }, { milestones: null }]) {
    const answer = planning([{ milestones: [part('A'), part('B', { estimate_changed_lines: 20 })] }, nothing], { tests: () => null });
    const { value, kinds } = await runWorkflow(baseArgs(), answer);
    assert.equal(countOf(kinds, 'build'), 2);
    assert.equal(value.milestone_flags.length, 1);
  }
});

test('a long job the plan lists runs in no build and comes back to be run after it', async () => {
  const job = 'Calibrate the limits on the 28 projects';
  const { value, calls } = await run([{ milestones: milestonesOf(1), after_build: [job] }]);
  assert.deepEqual(value.after_build, [job]);
  assert.match(ofKind(calls, 'build')[0].prompt, new RegExp(`run after the build, so run none of them:\\n> ${job}`));
});

const CONFLICT = 'The request adds todo-added; docs/ARCHITECTURE.md says it was removed. Which holds?';
test('a conflict the plan or the test writer finds stops the run before anything is built, and asks the user', async () => {
  const tests = () => ({ each: [], conflicts: [CONFLICT] });
  const rows = [
    ['the plan', [{ milestones: milestonesOf(2), conflicts: [CONFLICT] }], {}, ['plan']],
    ['the test writer', [{ milestones: milestonesOf(2) }], { tests }, ['plan', 'tests']],
  ];
  for (const [name, plans, overrides, steps] of rows) {
    const { value, kinds } = await run(plans, overrides);
    assert.deepEqual(kinds, steps, name);
    assert.equal(value.status, 'needs-attention', name);
    assert.match(value.stopped, /conflicts/, name);
    assert.deepEqual(value.needs_decision, [CONFLICT], name);
    assert.deepEqual(value.not_started, ['Milestone 1', 'Milestone 2'], name);
  }
});

test('a pause keeps what the builders had to tell the user, the flags and the long jobs, and a resumed run returns them', async () => {
  const milestones = [part('A'), part('B', { estimate_changed_lines: 20 })];
  const built = () => ({ status: 'done', summary: 's', left: [], tests_command: 'node --test a', needs_decision: ['a limit was raised'] });
  const paused = await run([{ milestones, after_build: ['measure'] }], { built, paused: () => PAUSED_EXIT });
  assert.equal(paused.value.status, 'paused');
  assert.deepEqual(paused.value.needs_decision, ['A: a limit was raised']);
  assert.equal(checkpointProblem(paused.value.resume), null);
  const { value } = await runWorkflow(baseArgs({ resume: JSON.parse(JSON.stringify(paused.value.resume.state)) }), scenario({ milestones, built }));
  assert.deepEqual(value.needs_decision, ['A: a limit was raised', 'B: a limit was raised']);
  assert.deepEqual([value.after_build, value.milestone_flags.length], [['measure'], 1]);
});

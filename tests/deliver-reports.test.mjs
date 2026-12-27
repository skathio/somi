// What a staged run tells the user, which tests its checks run, and the two commands beside it: `somi run` and `somi steps`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { advise } from '../scripts/lib/advisor.mjs';
import { REPO, makeRepo, somi, writeFiles } from './helpers.mjs';
import { APPROVED, BUILT_DONE, ONE_REVIEWER, SUITE_COMMAND, baseArgs, commandsIn, finding, milestonesOf, ofKind, reviewOf, runWorkflow, scenario } from './lean-deliver-harness.mjs';
import { tempDir } from './lint-harness.mjs';

const NEEDS_SH = process.platform === 'win32' ? { skip: 'needs sh' } : {};
const blockedOnce = (second = APPROVED) => (n) => (n === 0 ? reviewOf('request-changes', [finding('Blocker')]) : second);

test('what each builder and the fixer need the user to know comes back whole, once, ahead of the reviews', async () => {
  const long = `the limit went from 60 to 300: ${'x'.repeat(3000)}`;
  const twice = ['a file with a space is skipped', 'a file with a space is skipped'];
  const said = [{ warnings: twice }, { needs_decision: [long] }, { not_mine: ['the page needs a link'] }];
  const built = (n) => ({ ...BUILT_DONE, summary: 'y'.repeat(3000), ...said[n] });
  const fixed = () => ({ ...BUILT_DONE, warnings: ['the fix is slow'] });
  const { value } = await runWorkflow(baseArgs(), scenario({ milestones: milestonesOf(3), built, reviewPlan: ONE_REVIEWER, reviewed: blockedOnce(), fixed }));
  assert.deepEqual(value.needs_decision, [`Milestone 2: ${long}`]);
  assert.deepEqual(value.warnings, ['Milestone 1: a file with a space is skipped', 'The fix: the fix is slow']);
  assert.deepEqual(value.not_mine, ['Milestone 3: the page needs a link']);
  const keys = Object.keys(value);
  assert.ok(keys.indexOf('not_mine') < keys.indexOf('reviews'));
});

test('a rebuild keeps what the build before it had to say, and a list of the wrong type is no list', async () => {
  const built = (n) => (n === 0 ? { ...BUILT_DONE, needs_decision: ['which format?'] } : { ...BUILT_DONE, needs_decision: 'none', warnings: null });
  const { value } = await runWorkflow(baseArgs(), scenario({ built, exitOf: (n) => (n === 0 ? 1 : 0) }));
  assert.deepEqual([value.needs_decision, value.warnings], [['Only milestone: which format?'], []]);
});

const GAP = finding('Minor', { defence: true, claim: 'the new parser takes quadratic time' });
test('a security gap the second review finds is open, not a note, and gets no second fix', async () => {
  const reviewed = blockedOnce(reviewOf('approve-with-comments', [GAP, finding('Nit')]));
  const { value, calls } = await runWorkflow(baseArgs(), scenario({ reviewPlan: ONE_REVIEWER, reviewed }));
  assert.equal(value.status, 'needs-attention');
  assert.match(value.stopped, /second review found a gap/);
  assert.equal(value.open_findings.length, 1);
  assert.ok(value.open_findings[0].includes(GAP.claim));
  assert.ok(value.notes.length === 1 && value.notes[0].startsWith('Nit'));
  assert.equal(ofKind(calls, 'fix').length, 1);
});

test('the suite runs beside only the milestone tests a builder did not say it covers', async () => {
  const command = (n) => `node --test m${n}`;
  const rows = [['covered', true, false], ['not covered', false, true], ['not said', undefined, true], ['said with text', 'true', true]];
  for (const [name, in_suite, runs] of rows) {
    const built = (n) => ({ ...BUILT_DONE, tests_command: command(n + 1), in_suite: n === 0 ? in_suite : true });
    const { calls } = await runWorkflow(baseArgs(), scenario({ milestones: milestonesOf(2), built, reviewPlan: ONE_REVIEWER, reviewed: blockedOnce() }));
    const [, last, final] = ofKind(calls, 'check').map((c) => commandsIn(c.prompt));
    for (const list of [last, final]) assert.equal(list.includes(command(1)), runs, name);
    for (const list of [last, final]) assert.equal(list.filter((c) => c === SUITE_COMMAND).length, 1, name);
    assert.ok(last.includes(command(2)) && !final.includes(command(2)), name);
  }
});

test('a builder runs its own tests and the gate, and leaves the whole suite to the check', async () => {
  const { calls } = await runWorkflow(baseArgs(), scenario());
  const [build] = ofKind(calls, 'build');
  assert.match(build.prompt, /Do not run the project's whole test suite/);
  assert.ok(build.prompt.includes(`which only a check runs: ${SUITE_COMMAND}`), 'no line offers it the suite as its own command');
  assert.doesNotMatch(build.prompt, /Tests run with/);
});

test('a builder is told that a choice it made is a warning, and only what needs a yes is a decision', async () => {
  const { calls } = await runWorkflow(baseArgs(), scenario());
  const [{ prompt }] = ofKind(calls, 'build');
  assert.match(prompt, /In needs_decision, list only what must not stand without the user's yes/);
  assert.match(prompt, /In warnings, list [^.]*each choice you made where the request was open/);
});

test('a check is one somi run command, and a quote in a command stays inside it', NEEDS_SH, async (t) => {
  const quoted = `sh -c 'printf %s "it'\\''s"; exit 4'`;
  const { calls } = await runWorkflow(baseArgs(), scenario({ built: () => ({ ...BUILT_DONE, tests_command: quoted }) }));
  const [check] = ofKind(calls, 'check');
  assert.equal(commandsIn(check.prompt)[0], quoted);
  const line = check.prompt.split('\n').at(-1);
  assert.ok(line.startsWith('somi run -- '));
  const words = spawnSync('sh', ['-c', `printf '%s\\n' ${line.slice('somi run -- '.length)}`], { encoding: 'utf8' }).stdout.trim().split('\n');
  assert.deepEqual(words, commandsIn(check.prompt), 'a shell reads the same commands');
  const { ran } = JSON.parse(somi(makeRepo(t), ['run', '--', words[0]]).stdout);
  assert.deepEqual(ran, [{ exit: 4, output: 'it\'s' }]);
});

test('somi run runs commands one after another from the repository root, past a failure, with the end of a failed one\'s output', NEEDS_SH, (t) => {
  const dir = makeRepo(t);
  writeFiles(dir, { 'sub/x': '' });
  const r = somi(path.join(dir, 'sub'), ['run', '--', 'sleep 0.2; echo one >> log; exit 3', 'test "$(cat log)" = one', 'test -d sub && echo quiet', 'yes | head -c 5000; echo; echo END >&2; exit 1', 'no-such-program-here', 'kill -9 $$']);
  assert.equal(r.status, 0, r.stderr);
  const { ran } = JSON.parse(r.stdout);
  assert.deepEqual(ran.map((x) => x.exit === 0), [false, true, true, false, false, false]);
  assert.equal(ran[0].exit, 3);
  assert.deepEqual(ran[2], { exit: 0 }, 'a command that passed carries no output');
  assert.ok(ran[3].output.length > 0 && ran[3].output.length <= 600);
  assert.equal(ran[4].exit, 127);
  for (const args of [['run'], ['run', '--', ' ']]) assert.equal(somi(dir, args).status, 64);
});

test('somi steps gives each step\'s time and tokens from the host\'s record of the run', (t) => {
  const home = tempDir(t);
  const record = (id, text) => writeFiles(home, { [`projects/p/session/workflows/${id}.json`]: text });
  const agent = (label, extra) => ({ type: 'workflow_agent', label, model: 'm', durationMs: 90000, tokens: 1200, promptPreview: 'not shown', ...extra });
  record('wf_ok-1', JSON.stringify({ durationMs: 180000, totalTokens: 2500, workflowProgress: [{ type: 'workflow_phase', title: 'Plan' }, agent('plan'), agent('build', { durationMs: undefined, tokens: 'many' })] }));
  record('wf_bad', '{');
  const steps = (ids) => somi(home, ['steps', ...ids], { env: { CLAUDE_CONFIG_DIR: home } });
  assert.deepEqual(JSON.parse(steps(['wf_ok-1']).stdout), { run: 'wf_ok-1', minutes: 3, tokens: 2500, steps: [{ step: 'plan', model: 'm', minutes: 1.5, tokens: 1200 }, { step: 'build', model: 'm', minutes: null, tokens: null }] });
  for (const ids of [['wf_none'], ['wf_bad'], ['../wf_ok-1'], ['wf_../../x'], [], ['wf_ok-1', 'wf_bad']]) assert.equal(steps(ids).status, 64, ids.join(' '));
});

test('the session is told to relay the fields the run returns, and on Claude Code its time and tokens', async (t) => {
  const { value } = await runWorkflow(baseArgs(), scenario());
  const root = makeRepo(t);
  const adviceOn = (host) => advise({ root, env: { ...process.env, SOMI_GLOBAL_CONFIG: '' }, config: {}, configLayers: [{}, {}], host, now: () => '2026-01-02T00:00:00Z' }, { request: 'Add a thing', staged: true, hint: 'build' }).advice;
  const claude = adviceOn('claude');
  for (const field of ['needs_decision', 'warnings', 'not_mine', 'after_build', 'open_findings', 'milestone_flags', 'not_started', 'deferred', 'uncovered_lines']) {
    assert.ok(Object.hasOwn(value, field), field);
    assert.ok(claude.includes(field), field);
  }
  assert.match(claude, /steps <run id>/);
  assert.doesNotMatch(adviceOn('copilot'), /steps <run id>/);
});

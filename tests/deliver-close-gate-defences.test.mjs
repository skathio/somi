// Defences of the close-open gate. The trace's test command is model output that gets run, so it reaches the check as one command
// or not at all; the check's report is data of any shape, so only an exit of 0 for that one command skips the close build; and a close
// build that fails halfway leaves the lines open, with the run going back to the user.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './helpers.mjs';
import { parseWorkflow } from '../scripts/lib/copilot-workflow.mjs';

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const parsed = parseWorkflow(fs.readFileSync(path.join(REPO, 'workflows', 'deliver-stages.js'), 'utf8'));
const OPEN = ['the export ignores state'];
const TESTS = 'node --test test/trace.test.mjs';
const NO_COMMAND = 'the trace gave no test command for its open lines';
const UNMET = 'a line of the request is still unmet';
const DONE = { status: 'done', summary: 'built', left: [] };
const exits = (prompt, code) => ({ ran: (prompt.match(/^\d+\. .*$/gm) ?? []).map(() => ({ exit: code, output: '' })) });

// Each stage is answered by the first entry whose label prefix matches; any other call is a build that reports done.
async function deliver({ tests_command = TESTS, openCheck = (prompt) => exits(prompt, 1), closeBuild = () => DONE, afterClose = (prompt) => exits(prompt, 0) } = {}) {
  const stages = [
    ['scout', () => ({ files: ['src/a.js'], test_command: 'node --test' })],
    ['plan', () => undefined],
    ['rules', () => ({ file: 'test/rules.test.mjs', command: 'node --test test/rules.test.mjs', rules: ['an export starts with a header row'] })],
    ['enumerate', () => ({ rows: [] })],
    ['harden', () => ({ items: [] })],
    ['check open lines', openCheck],
    ['check after closing lines', afterClose],
    ['check', (prompt) => exits(prompt, 0)],
    ['review plan', () => ({ needed: false })],
    ['close open lines', closeBuild],
    ['trace', () => ({ gaps: ['g'], fixed: [], open: OPEN, tests_command })],
  ];
  const calls = [];
  const agent = async (prompt, opts = {}) => {
    calls.push({ prompt, ...opts });
    const stage = stages.find(([prefix]) => (opts.label ?? '').startsWith(prefix));
    return stage ? stage[1](prompt) : DONE;
  };
  const pipeline = async (items, fn) => Promise.all(items.map((item, i) => fn(item, item, i)));
  const parallel = async (thunks) => Promise.all(thunks.map((f) => f()));
  const args = { request: 'Add an export', models: { low: 'cheap', medium: 'everyday', high: 'strong' } };
  const value = await new AsyncFunction('agent', 'pipeline', 'parallel', 'phase', 'log', 'args', parsed.body)(agent, pipeline, parallel, () => {}, () => {}, args);
  const labels = calls.map((c) => c.label ?? '');
  return { value, calls, checks: labels.filter((l) => l === 'check open lines').length, builds: labels.filter((l) => l.startsWith('close open lines')).length };
}

test('a tests_command that breaks the line is no command: the check never sees it, and the lines go back open', async () => {
  for (const breaker of ['\n', '\r\n', '\r', '\v', '\f', '\x85', ' ', ' ']) {
    const shown = JSON.stringify(breaker);
    const { value, calls, checks, builds } = await deliver({ tests_command: `${TESTS}${breaker}rm -rf build` });
    assert.equal(checks, 0, `${shown}: no check runs it`);
    assert.equal(builds, 0, `${shown}: no close build`);
    assert.ok(!calls.some((c) => c.prompt.includes('rm -rf build')), `${shown}: the second line reaches no agent`);
    assert.deepEqual(value.trace.open, OPEN, shown);
    assert.equal(value.trace.close_open_skipped, NO_COMMAND, shown);
    assert.equal(value.status, 'needs-attention', shown);
    assert.equal(value.stopped, UNMET, shown);
  }
});

test('a tests_command reaches the check once, as its one numbered entry, and a line break only at its ends is trimmed away', async () => {
  for (const command of [TESTS, `\n${TESTS}\r\n`]) {
    const { calls, checks, builds } = await deliver({ tests_command: command });
    assert.equal(checks, 1, 'the check runs once');
    const check = calls.find((c) => c.label === 'check open lines');
    assert.deepEqual(check.prompt.match(/^\d+\. .*$/gm), [`1. ${TESTS}`]);
    assert.equal(builds, 1, 'it exits 1, so the build runs');
  }
});

test('a check report that does not show exit 0 for the one command runs the close build', async () => {
  const replies = [null, undefined, 'exit 0', 0, {}, { ran: 'exit 0' }, { ran: {} }, { ran: [] }, { ran: [0] }, { ran: [null] }, { ran: [{}] },
    { ran: [{ exit: '0' }] }, { ran: [{ exit: null }] }, { ran: [{ exit: false }] }, { ran: [{ exit: [0] }] }, { ran: [{ exit: 0 }, { exit: 0 }] }];
  for (const reply of replies) {
    const shown = JSON.stringify(reply) ?? 'undefined';
    const { value, checks, builds } = await deliver({ openCheck: () => reply });
    assert.equal(checks, 1, `${shown}: one check`);
    assert.equal(builds, 1, `${shown}: the build runs`);
    assert.equal(value.trace.close_open_skipped, null, shown);
  }
});

test('only the exit decides: a report of exit 0 skips the build whatever its output says', async () => {
  const { value, builds } = await deliver({ openCheck: () => ({ ran: [{ exit: 0, output: 'tests: 1 failed' }] }) });
  assert.equal(builds, 0);
  assert.equal(value.trace.close_open_skipped, 'the trace\'s tests pass, so no open line is shown unmet');
});

test('a close build that fails halfway leaves the lines open, closes none, and the run goes back to the user', async () => {
  const halfway = {
    'returns nothing': { closeBuild: () => null },
    'reports blocked': { closeBuild: () => ({ status: 'blocked', summary: 'a hook stopped it', left: [] }) },
    'checks fail after it': { afterClose: (prompt) => exits(prompt, 1) },
    'checks report nothing after it': { afterClose: () => null },
  };
  for (const [name, extra] of Object.entries(halfway)) {
    const { value, checks, builds } = await deliver(extra);
    assert.equal(checks, 1, `${name}: the tests ran once, and not again`);
    assert.equal(builds, 1, `${name}: one build, and no second one`);
    assert.deepEqual(value.trace.open, OPEN, `${name}: the lines stay open`);
    assert.deepEqual(value.trace.closed_open, [], `${name}: none closed`);
    assert.equal(value.trace.close_open_skipped, null, `${name}: the build ran`);
    assert.equal(value.status, 'needs-attention', name);
    assert.equal(value.stopped, UNMET, name);
  }
});

test('a close build that says done but leaves a line keeps every line open, with what it left', async () => {
  const { value } = await deliver({ closeBuild: () => ({ status: 'done', summary: 'partly', left: ['state needs a decision'] }) });
  assert.deepEqual(value.trace.open, [...OPEN, 'state needs a decision']);
  assert.deepEqual(value.trace.closed_open, []);
  assert.equal(value.stopped, UNMET);
});

// Edges of the close-open gate and the doctor's advisor report that the request leaves to the project's conventions: a test command
// of only spaces is no command, a cut advisor name never ends on half a character, and a settings file that cannot be read is passed over.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { REPO } from './helpers.mjs';
import { parseWorkflow } from '../scripts/lib/copilot-workflow.mjs';
import { runDoctor } from '../scripts/lib/doctor.mjs';

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const parsed = parseWorkflow(fs.readFileSync(path.join(REPO, 'workflows', 'deliver-stages.js'), 'utf8'));
const OPEN = ['the export ignores state'];
const NO_COMMAND = 'the trace gave no test command for its open lines';

// Each stage is answered by the first entry whose label prefix matches; any other call is a build that reports done.
const stagesFor = (tests_command) => [
  ['scout', () => ({ files: ['src/a.js'], test_command: 'node --test' })],
  ['plan', () => undefined],
  ['rules', () => ({ file: 'test/rules.test.mjs', command: 'node --test test/rules.test.mjs', rules: ['an export starts with a header row'] })],
  ['enumerate', () => ({ rows: [] })],
  ['harden', () => ({ items: [] })],
  ['check', (prompt) => ({ ran: (prompt.match(/^\d+\. .*$/gm) ?? []).map(() => ({ exit: 0, output: '' })) })],
  ['review plan', () => ({ needed: false })],
  ['trace', () => ({ gaps: ['g'], fixed: [], open: OPEN, tests_command })],
];

// Runs the workflow the way Claude Code does, with agent() a global, and records each call.
async function deliver(tests_command) {
  const stages = stagesFor(tests_command);
  const calls = [];
  const agent = async (prompt, opts = {}) => {
    calls.push({ prompt, ...opts });
    const stage = stages.find(([prefix]) => (opts.label ?? '').startsWith(prefix));
    return stage ? stage[1](prompt) : { status: 'done', summary: 'built', left: [] };
  };
  const pipeline = async (items, fn) => Promise.all(items.map((item, i) => fn(item, item, i)));
  const parallel = async (thunks) => Promise.all(thunks.map((f) => f()));
  const args = { request: 'Add an export', models: { low: 'cheap', medium: 'everyday', high: 'strong' } };
  const value = await new AsyncFunction('agent', 'pipeline', 'parallel', 'phase', 'log', 'args', parsed.body)(agent, pipeline, parallel, () => {}, () => {}, args);
  return { value, labels: calls.map((c) => c.label ?? ''), calls };
}

test('a tests_command of only white space is no command: neither the check nor the close-open build runs', async () => {
  for (const blank of [' ', '   ', '\t', ' \n ']) {
    const { value, labels } = await deliver(blank);
    const shown = JSON.stringify(blank);
    assert.ok(!labels.includes('check open lines'), `${shown}: no check`);
    assert.deepEqual(labels.filter((l) => l.startsWith('close open lines')), [], `${shown}: no build`);
    assert.deepEqual(value.trace.open, OPEN, `${shown}: the lines stay open`);
    assert.equal(value.status, 'needs-attention', shown);
    assert.equal(value.stopped, 'a line of the request is still unmet', shown);
    assert.equal(value.trace.close_open_skipped, NO_COMMAND, shown);
  }
});

test('a tests_command with white space around it is still run', async () => {
  const { value, calls } = await deliver('  node --test test/trace.test.mjs  ');
  const check = calls.find((c) => c.label === 'check open lines');
  assert.match(check.prompt, /^1\. node --test test\/trace\.test\.mjs$/m);
  assert.equal(value.trace.close_open_skipped, 'the trace\'s tests pass, so no open line is shown unmet');
});

// The doctor reads settings from a home and a project of its own, with the probes blocked.
function advisorOf(t, { user, project, local }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'somi-advisor-edges-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const home = path.join(dir, 'home');
  const root = path.join(dir, 'repo');
  const write = (file, body) => { if (body === undefined) return; fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof body === 'string' ? body : JSON.stringify(body)); };
  write(path.join(home, '.claude', 'settings.json'), user);
  write(path.join(root, '.claude', 'settings.json'), project);
  write(path.join(root, '.claude', 'settings.local.json'), local);
  fs.mkdirSync(root, { recursive: true });
  return runDoctor({ root, home, host: 'claude', platform: 'linux', env: {}, exec: () => ({ status: 1 }), removeFile: () => {} }).advisor;
}

test('the 100-character cut never leaves half of a character that takes two code units', (t) => {
  const pair = '\u{1F600}';
  assert.equal(advisorOf(t, { user: { advisorModel: `${'a'.repeat(99)}${pair}` } }), 'a'.repeat(99), 'a pair across the cut is dropped whole');
  assert.equal(advisorOf(t, { user: { advisorModel: `${'a'.repeat(98)}${pair}b` } }), `${'a'.repeat(98)}${pair}`, 'a pair that ends at the cut is kept');
  assert.equal(advisorOf(t, { user: { advisorModel: `${'a'.repeat(100)}${pair}` } }), 'a'.repeat(100), 'a pair past the cut changes nothing');
  assert.equal(advisorOf(t, { user: { advisorModel: pair } }), pair, 'a short value is untouched');
});

test('a settings file that cannot be read is passed over, and an earlier file\'s advisorModel still counts', (t) => {
  assert.equal(advisorOf(t, { user: { advisorModel: 'opus' }, project: '{ not json' }), 'opus');
  assert.equal(advisorOf(t, { user: { advisorModel: 'opus' }, project: { advisorModel: 'sonnet' }, local: '{ not json' }), 'sonnet');
  assert.equal(advisorOf(t, { user: '{ not json', local: { advisorModel: 'haiku' } }), 'haiku');
  assert.equal(advisorOf(t, { user: '{ not json', project: '[]', local: '"opus"' }), null, 'no readable file sets it');
});

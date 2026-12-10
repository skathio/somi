// The close-open gate, per-stage effort and the doctor's advisor report, held to the request that added them: an open line from the
// trace gets the close build only when its own tests fail when run, relay stages run at low effort on both hosts, and on Claude Code
// the doctor reports the advisor without it ever deciding the verdict.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { REPO } from './helpers.mjs';
import { parseWorkflow, runOnCopilot } from '../scripts/lib/copilot-workflow.mjs';
import { runDoctor } from '../scripts/lib/doctor.mjs';

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const parsed = parseWorkflow(fs.readFileSync(path.join(REPO, 'workflows', 'deliver-stages.js'), 'utf8'));
const MODELS = { low: 'cheap', medium: 'everyday', high: 'strong' };

// Runs the workflow the way Claude Code does, with agent() a global, and records each call with its options.
async function runClaude(args, answer) {
  const calls = [];
  const agent = async (prompt, opts = {}) => { calls.push({ prompt, ...opts }); return answer(prompt, opts); };
  const pipeline = async (items, fn) => Promise.all(items.map((item, i) => fn(item, item, i)));
  const parallel = async (thunks) => Promise.all(thunks.map((f) => f()));
  const value = await new AsyncFunction('agent', 'pipeline', 'parallel', 'phase', 'log', 'args', parsed.body)(agent, pipeline, parallel, () => {}, () => {}, args);
  return { value, calls };
}

// Runs it through Copilot's run context, which gets only the options Copilot takes.
async function runCopilot(args, answer) {
  const calls = [];
  const ctx = {
    args,
    agent: async (prompt, opts) => { calls.push({ prompt, ...opts }); return answer(prompt, { ...opts, agentType: opts.agent }); },
    pipeline: async (items, stage) => Promise.all(items.map((item, i) => stage(item, item, i))),
    parallel: async (thunks) => Promise.all(thunks.map((f) => f())),
    phase: () => {}, log: () => {},
  };
  return { value: await runOnCopilot(parsed, ctx), calls };
}

const DONE = { status: 'done', summary: 'built', left: [] };
const SCOUTED = { files: ['src/a.js'], test_command: 'node --test', repro_test: 'test/repro.test.js', repro_command: 'node --test test/repro.test.js' };
const RULES = { file: 'test/rules.test.mjs', command: 'node --test test/rules.test.mjs', rules: ['an export starts with a header row'] };
const SEATS = { needed: true, tree: 't', reviewers: [{ agent: 'somi:somi-security-reviewer', model: 'strong', brief: 'Review this diff.' }] };
const TESTS = 'node --test test/trace.test.mjs';
const OPEN = ['the export ignores state'];
// A check reports one exit code per numbered command it was given.
const exits = (prompt, code) => ({ ran: (prompt.match(/^\d+\. .*$/gm) ?? []).map(() => ({ exit: code, output: code ? 'tests: 1 failed' : '' })) });

// Each stage is answered by the first entry whose label prefix matches; a reviewer gets a clean review and any build reports done.
function answers({ traced, openExit = 1, hardened = { items: [] }, verdicts = { verdicts: [] }, needed = false } = {}) {
  const stages = [
    ['scout', () => SCOUTED],
    ['check repro', () => ({ failed: true })],
    ['plan', () => undefined],
    ['rules', () => RULES],
    ['enumerate', () => ({ rows: [{ where: 'src/a.js:3', what: 'the name a caller sends looks up a record' }] })],
    ['harden', () => hardened],
    ['check decisions', () => verdicts],
    ['check safe verdicts', () => ({ verdicts: [] })],
    ['check open lines', (prompt) => exits(prompt, openExit)],
    ['check', (prompt) => exits(prompt, 0)],
    ['keep rules', (prompt) => exits(prompt, 0)],
    ['review plan', () => (needed ? SEATS : { needed: false })],
    ['trace', () => traced],
  ];
  return (prompt, opts) => {
    const stage = stages.find(([prefix]) => (opts.label ?? '').startsWith(prefix));
    if (stage) return stage[1](prompt);
    return opts.agentType ? { agent: 'somi-security-reviewer', verdict: 'approve', findings: [] } : DONE;
  };
}

const deliver = (traced, extra = {}) => runClaude({ request: 'Add an export', models: MODELS }, answers({ traced, ...extra }));
const labels = (calls) => calls.map((c) => c.label ?? '');
const closeBuilds = (calls) => labels(calls).filter((l) => l.startsWith('close open lines'));
const NO_COMMAND = 'the trace gave no test command for its open lines';
const TESTS_PASS = 'the trace\'s tests pass, so no open line is shown unmet';

test('the trace is asked for tests_command, the command that runs only its own test file, in the rules stage\'s terms', async () => {
  const { calls } = await deliver({ gaps: [], fixed: [], open: [] });
  const trace = calls.find((c) => c.label === 'trace');
  assert.equal(trace.schema.properties.tests_command.type, 'string');
  assert.match(trace.prompt, /the command that runs only it\b/);
});

test('open lines with a tests_command that exits 1 run `check open lines` on low, once, then `close open lines on high`', async () => {
  const { value, calls } = await deliver({ gaps: ['g'], fixed: [], open: OPEN, tests_command: TESTS }, { openExit: 1 });
  const checks = calls.filter((c) => c.label === 'check open lines');
  assert.equal(checks.length, 1, 'the command runs once');
  assert.equal(checks[0].model, 'cheap', 'the check is on the low tier');
  assert.ok(checks[0].prompt.includes(TESTS), 'the check runs the trace\'s own command');
  assert.deepEqual(closeBuilds(calls), ['close open lines on high']);
  assert.ok(labels(calls).indexOf('check open lines') < labels(calls).indexOf('close open lines on high'), 'the check comes first');
  assert.equal(value.trace.close_open_skipped, null, 'the close-open build ran');
  assert.deepEqual(value.trace.closed_open, OPEN);
});

test('a test command that cannot run, such as exit 127, still counts as failing and runs the close-open build', async () => {
  const { value, calls } = await deliver({ gaps: ['g'], fixed: [], open: OPEN, tests_command: TESTS }, { openExit: 127 });
  assert.deepEqual(closeBuilds(calls), ['close open lines on high']);
  assert.equal(value.trace.close_open_skipped, null);
});

test('open lines whose tests_command exits 0 get no close-open build, stay open, and the run ends needs-attention', async () => {
  const { value, calls } = await deliver({ gaps: ['g'], fixed: [], open: OPEN, tests_command: TESTS }, { openExit: 0 });
  assert.equal(calls.filter((c) => c.label === 'check open lines').length, 1);
  assert.deepEqual(closeBuilds(calls), []);
  assert.deepEqual(value.trace.open, OPEN);
  assert.equal(value.status, 'needs-attention');
  assert.equal(value.stopped, 'a line of the request is still unmet');
  assert.equal(value.trace.close_open_skipped, TESTS_PASS);
});

test('open lines with tests_command missing, empty or not a string run neither the check nor the build', async () => {
  const commands = [{}, { tests_command: '' }, { tests_command: 42 }, { tests_command: null }, { tests_command: [TESTS] }, { tests_command: { cmd: TESTS } }];
  for (const command of commands) {
    const { value, calls } = await deliver({ gaps: ['g'], fixed: [], open: OPEN, ...command });
    const shown = JSON.stringify(command);
    assert.ok(!labels(calls).includes('check open lines'), `${shown}: no check`);
    assert.deepEqual(closeBuilds(calls), [], `${shown}: no build`);
    assert.deepEqual(value.trace.open, OPEN, `${shown}: the lines stay open`);
    assert.equal(value.status, 'needs-attention', shown);
    assert.equal(value.stopped, 'a line of the request is still unmet', shown);
    assert.equal(value.trace.close_open_skipped, NO_COMMAND, shown);
  }
});

test('one open line is enough to run the gate, and with none neither the check nor the build runs', async () => {
  const none = await deliver({ gaps: [], fixed: [], open: [], tests_command: TESTS });
  assert.ok(!labels(none.calls).includes('check open lines'));
  assert.deepEqual(closeBuilds(none.calls), []);
  assert.equal(none.value.trace.close_open_skipped, null, 'no line was open');
  assert.equal(none.value.status, 'done');
  const one = await deliver({ gaps: ['g'], fixed: [], open: OPEN, tests_command: TESTS }, { openExit: 1 });
  assert.ok(labels(one.calls).includes('check open lines'));
});

// One run that reaches every stage: a bug with a reproduction, shards, a reviewer, a hardening with a defence, a decision and a
// permissive safe verdict, a trace that names a rule test wrong and leaves a line open with a failing test command.
const EVERY_STAGE = { request: 'Add an export', route: 'debug', models: MODELS, shards: { 'work-item.start': ['jira:fetch'], 'review.done': ['github:comment'] } };
const everyStage = () => answers({
  needed: true,
  traced: { gaps: ['g'], fixed: [], open: OPEN, tests_command: TESTS, rules_wrong: ['test/rules.test.mjs: pins an order the request does not give'] },
  hardened: { items: [
    { place: 'src/a.js:3', disposition: 'defend', defence: 'refuse an unknown name', why: 'w' },
    { place: 'src/a.js:9', disposition: 'needs_decision', defence: 'refuse an empty export', why: 'w', line: 1 },
    { place: 'src/a.js:12', disposition: 'safe', defence: '', why: 'an unknown field is ignored', basis: 'ignores' },
  ] },
  verdicts: { verdicts: [{ states: true }] },
});
const LOW = ['check', 'keep rules', 'check repro', 'review plan', 'review plan after hardening', 'check after hardening', 'check open lines', 'check after closing lines', 'work-item.start: jira:fetch', 'review.done: github:comment'];
const SESSION = ['scout', 'enumerate', 'plan', 'rules', 'rules repair', 'build on medium', 'build after trace', 'close open lines on high', 'trace', 'harden', 'apply defences', 'check decisions', 'check safe verdicts', 'somi:somi-security-reviewer'];

test('on Claude Code the relay stages pass effort low, and every other stage passes no effort', async () => {
  const { calls } = await runClaude(EVERY_STAGE, everyStage());
  for (const label of [...LOW, ...SESSION]) assert.ok(labels(calls).includes(label), `${label} ran`);
  for (const c of calls) {
    if (LOW.includes(c.label)) assert.equal(c.effort, 'low', `${c.label} runs at low effort`);
    else assert.equal(c.effort, undefined, `${c.label} runs at the session's effort`);
  }
});

test('on Copilot the same relay stages reach ctx.agent with reasoningEffort low, and no other call carries it', async () => {
  const { calls } = await runCopilot(EVERY_STAGE, everyStage());
  for (const label of [...LOW, ...SESSION]) assert.ok(labels(calls).includes(label), `${label} ran`);
  for (const c of calls) {
    if (LOW.includes(c.label)) assert.equal(c.reasoningEffort, 'low', `${c.label} runs at low effort`);
    else assert.equal(c.reasoningEffort, undefined, `${c.label} carries no reasoningEffort`);
  }
});

// The doctor reads settings from a home and a project of its own, with the probes blocked so the verdict is a PASS to compare against.
function place(t, { user, project, local } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'somi-advisor-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const home = path.join(dir, 'home');
  const root = path.join(dir, 'repo');
  const write = (file, body) => { if (body === undefined) return; fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof body === 'string' ? body : JSON.stringify(body)); };
  write(path.join(home, '.claude', 'settings.json'), user);
  write(path.join(root, '.claude', 'settings.json'), project);
  write(path.join(root, '.claude', 'settings.local.json'), local);
  fs.mkdirSync(root, { recursive: true });
  return { home, root };
}
const blockedProbes = () => ({ status: 1 });
const openProbes = () => ({ status: 0 });
const doctorAt = ({ home, root }, over = {}) => runDoctor({ root, home, host: 'claude', platform: 'linux', env: {}, exec: blockedProbes, removeFile: () => {}, ...over });
const advisorLines = (report) => report.warnings.filter((w) => w.includes('/advisor'));

test('doctor on claude reports advisorModel from the user settings, and gives no advisor warning', (t) => {
  const report = doctorAt(place(t, { user: { advisorModel: 'opus' } }));
  assert.equal(report.advisor, 'opus');
  assert.deepEqual(advisorLines(report), []);
});

test('advisorModel merges over user, project and local settings, the later file winning', (t) => {
  assert.equal(doctorAt(place(t, { user: { advisorModel: 'opus' }, project: { advisorModel: 'sonnet' } })).advisor, 'sonnet');
  assert.equal(doctorAt(place(t, { user: { advisorModel: 'opus' }, project: { advisorModel: 'sonnet' }, local: { advisorModel: 'haiku' } })).advisor, 'haiku');
  assert.equal(doctorAt(place(t, { project: { advisorModel: 'sonnet' } })).advisor, 'sonnet');
  assert.equal(doctorAt(place(t, { local: { advisorModel: 'haiku' } })).advisor, 'haiku');
});

test('a non-empty advisorModel is cut to 100 characters', (t) => {
  assert.equal(doctorAt(place(t, { user: { advisorModel: 'm' } })).advisor, 'm');
  assert.equal(doctorAt(place(t, { user: { advisorModel: 'a'.repeat(99) } })).advisor, 'a'.repeat(99));
  assert.equal(doctorAt(place(t, { user: { advisorModel: 'a'.repeat(100) } })).advisor, 'a'.repeat(100));
  assert.equal(doctorAt(place(t, { user: { advisorModel: 'b'.repeat(101) } })).advisor, 'b'.repeat(100));
});

test('advisor is null when advisorModel is missing, empty, not a string, or the settings file is unreadable', (t) => {
  const cases = [undefined, {}, { advisorModel: '' }, { advisorModel: 42 }, { advisorModel: true }, { advisorModel: ['opus'] }, { advisorModel: { model: 'opus' } }, { advisorModel: null }, '{ not json'];
  for (const user of cases) {
    const report = doctorAt(place(t, { user }));
    assert.ok(Object.hasOwn(report, 'advisor'), `${JSON.stringify(user)}: the field is there`);
    assert.equal(report.advisor, null, JSON.stringify(user));
  }
});

test('CLAUDE_CODE_DISABLE_ADVISOR_TOOL=1 reports the advisor disabled, with no advisor warning', (t) => {
  for (const user of [{ advisorModel: 'opus' }, {}]) {
    const report = doctorAt(place(t, { user }), { env: { CLAUDE_CODE_DISABLE_ADVISOR_TOOL: '1' } });
    assert.equal(report.advisor, 'disabled');
    assert.deepEqual(advisorLines(report), []);
  }
  assert.equal(doctorAt(place(t, { user: { advisorModel: 'opus' } }), { env: { CLAUDE_CODE_DISABLE_ADVISOR_TOOL: '0' } }).advisor, 'opus', 'only "1" disables it');
});

test('with no advisor and high mapped above main, doctor adds one warning naming /advisor and the high model', (t) => {
  const config = { tiers: { claude: { high: 'opus', medium: 'sonnet' } } };
  const lines = advisorLines(doctorAt(place(t), { config }));
  assert.equal(lines.length, 1);
  assert.match(lines[0], /\/advisor opus\b/);
  assert.match(lines[0], /stronger model/i);
  assert.match(lines[0], /whole conversation/i);
  assert.match(lines[0], /experimental/i);
  assert.match(lines[0], /Anthropic API only/i);
});

test('no advisor warning when high and main are the same model, after the ceiling', (t) => {
  const same = { tiers: { claude: { high: 'sonnet', medium: 'sonnet' } } };
  assert.deepEqual(advisorLines(doctorAt(place(t), { config: same })), []);
  const capped = { tiers: { ceiling: 'medium', claude: { high: 'opus', medium: 'sonnet' } } };
  assert.deepEqual(advisorLines(doctorAt(place(t), { config: capped })), [], 'a ceiling of medium makes high the main model');
  const mainHigh = { tiers: { main: 'high', claude: { high: 'opus', medium: 'sonnet' } } };
  assert.deepEqual(advisorLines(doctorAt(place(t), { config: mainHigh })), [], 'main on high is the high model');
});

test('doctor on copilot has no advisor field and no advisor warning', (t) => {
  const at = place(t, { user: { advisorModel: 'opus' } });
  const config = { tiers: { copilot: { low: 'a', medium: 'b', high: 'c' } } };
  const report = doctorAt(at, { host: 'copilot', config, env: { COPILOT_HOME: path.join(at.home, '.copilot') } });
  assert.equal(Object.hasOwn(report, 'advisor'), false);
  assert.deepEqual(advisorLines(report), []);
});

test('the advisor never changes ok or verdict, on either host', (t) => {
  const settings = [{}, { advisorModel: 'opus' }];
  for (const user of settings) {
    for (const env of [{}, { CLAUDE_CODE_DISABLE_ADVISOR_TOOL: '1' }]) {
      const at = place(t, { user });
      assert.deepEqual([doctorAt(at, { env }).ok, doctorAt(at, { env }).verdict], [true, 'PASS']);
      assert.deepEqual([doctorAt(at, { env, exec: openProbes }).ok, doctorAt(at, { env, exec: openProbes }).verdict], [false, 'FAIL']);
      const copilot = doctorAt(at, { host: 'copilot', env: { ...env, COPILOT_HOME: path.join(at.home, '.copilot') } });
      assert.deepEqual([copilot.ok, copilot.verdict], [true, 'PASS']);
    }
  }
});

const doc = (name) => fs.readFileSync(path.join(REPO, name), 'utf8');
// The text of a markdown section, from its heading to the next heading of the same level.
const section = (text, heading) => {
  const start = text.indexOf(heading);
  assert.ok(start >= 0, `${heading} is there`);
  const level = heading.match(/^#+ /)[0];
  const next = text.indexOf(`\n${level}`, start + heading.length);
  return text.slice(start, next < 0 ? undefined : next);
};

test('the architecture describes the close-open gate, the low-effort relay stages, and each post-build stage\'s leave-one-out', () => {
  const part = section(doc('docs/ARCHITECTURE.md'), '## Workflows and the library');
  assert.match(part, /close open lines|close-open/i);
  assert.match(part, /effort/i);
  assert.match(part, /leave-one-out/i);
  for (const stage of ['trace', 'enumerate', 'harden', 'check decisions', 'check safe verdicts', 'apply defences']) assert.match(part, new RegExp(stage, 'i'), stage);
  assert.match(part, /security tasks/i, 'a security-facing stage goes only on a record with no loss on the security tasks');
});

test('the benchmark guide describes the per-stage leave-one-out and cites the stage-spend record', () => {
  const text = doc('docs/BENCHMARK.md');
  assert.match(text, /leave-one-out/i);
  assert.match(text, /ablation/i);
  assert.match(text, /k\s*(≥|>=)\s*4/);
  assert.ok(text.includes('benchmarks/records/release-3ec4b1918ad3-stages.md'));
});

test('the doctor lines in the guides mention the advisor, and the changelog has an Unreleased entry for it', () => {
  const doctorLine = (name) => doc(name).split('\n').find((l) => /doctor/.test(l) && /checks/i.test(l)) ?? '';
  assert.match(doctorLine('docs/commands.md'), /advisor/i);
  assert.match(doctorLine('docs/getting-started.md'), /advisor/i);
  assert.match(section(doc('CHANGELOG.md'), '## [Unreleased]'), /advisor/i);
});

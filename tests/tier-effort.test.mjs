// An effort beside the model of each tier: how a tier's value is read, and that the tier hook, launch and setup pass the effort on with the
// model, or pass none when none is set. The reviewers and the staged workflow are in tests/tier-effort-workflow.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { runDoctor } from '../scripts/lib/doctor.mjs';
import { launchPlan } from '../scripts/lib/launch.mjs';
import { setupAgent } from '../scripts/lib/setup.mjs';
import { mainTier, resolveSpawn } from '../scripts/lib/tiers.mjs';
import { ASKED_SECURITY_REVIEW } from '../scripts/lib/workflows.mjs';
import { REPO, makeRepo, writeFiles } from './helpers.mjs';

const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const COPILOT_EFFORTS = [...CLAUDE_EFFORTS, 'none', 'minimal'];
const INVALID = ['ultra', 'HIGH', '', ' high', 5, true, null, ['high'], { level: 'high' }];
const on = (host, tiers, more = {}) => ({ tiers: { [host]: tiers, ...more } });
const spawnOf = (config, host, tier) => { const r = resolveSpawn(config, host, tier); return [r.tier, r.model, r.effort ?? null]; };

// ------------------------------------------------------------------------------------------------- how a tier is read

test('a tier is a model name, as before, or an object with a model, an effort, both or neither', () => {
  const rows = [
    ['nothing set', {}, ['high', 'opus', null]],
    ['a model name', on('claude', { high: 'my-model' }), ['high', 'my-model', null]],
    ['a model and an effort', on('claude', { high: { model: 'my-model', effort: 'xhigh' } }), ['high', 'my-model', 'xhigh']],
    ['a model alone', on('claude', { high: { model: 'my-model' } }), ['high', 'my-model', null]],
    ['an effort alone keeps the default model', on('claude', { high: { effort: 'max' } }), ['high', 'opus', 'max']],
    ['an empty object', on('claude', { high: {} }), ['high', 'opus', null]],
    ['a model of the wrong type', on('claude', { high: { model: 42, effort: 'low' } }), ['high', 'opus', 'low']],
    ['a model that is not a model name', on('claude', { high: { model: 'a b; c', effort: 'low' } }), ['high', 'opus', 'low']],
    ['a list', on('claude', { high: ['my-model'] }), ['high', 'opus', null]],
    ['another tier\'s effort', on('claude', { low: { effort: 'max' } }), ['high', 'opus', null]],
  ];
  for (const [name, config, expected] of rows) assert.deepEqual(spawnOf(config, 'claude', 'high'), expected, name);
  assert.deepEqual(spawnOf(on('copilot', { high: { effort: 'high' } }), 'copilot', 'high'), ['high', null, 'high'], 'Copilot has no default model to keep');
  assert.equal(resolveSpawn(on('claude', { high: { model: 'my-model', effort: 'max' } }), 'claude', 'high').enforced, true);
});

const DOCTOR = { root: '/nowhere', platform: 'linux', home: '/nowhere-home', env: {}, exec: () => ({ status: 1 }), removeFile: () => {} };
const doctorOnEffort = (config, host) => runDoctor({ ...DOCTOR, host, config, globalConfig: config }).warnings.filter((w) => /effort/i.test(w));
const mediumWith = (host, effort) => on(host, { low: 'l', medium: { model: 'm', effort }, high: 'h' });

test('each host takes its own efforts, and any other value is ignored and named by the doctor', () => {
  for (const [host, effort] of [...CLAUDE_EFFORTS.map((e) => ['claude', e]), ...COPILOT_EFFORTS.map((e) => ['copilot', e])]) {
    const config = mediumWith(host, effort);
    assert.deepEqual([spawnOf(config, host, 'medium'), doctorOnEffort(config, host)], [['medium', 'm', effort], []], `${host} ${effort}`);
  }
  for (const [host, effort] of [['claude', 'none'], ['claude', 'minimal'], ...INVALID.flatMap((e) => [['claude', e], ['copilot', e]])]) {
    const name = `${host} ${JSON.stringify(effort)}`;
    const config = mediumWith(host, effort);
    assert.deepEqual(spawnOf(config, host, 'medium'), ['medium', 'm', null], name);
    const said = doctorOnEffort(config, host);
    assert.equal(said.length, 1, name);
    assert.match(said[0], /medium/, name);
    assert.ok(typeof effort !== 'string' || said[0].includes(effort), `${name}: the value is named: ${said[0]}`);
  }
});

test('the doctor also names an effort in the user\'s own file that a project\'s config hides, as a reviewer\'s comes from there', () => {
  const said = runDoctor({ ...DOCTOR, host: 'claude', config: mediumWith('claude', 'low'), globalConfig: mediumWith('claude', 'ultra') }).warnings.filter((w) => /effort/i.test(w));
  assert.equal(said.length, 1);
  assert.match(said[0], /tiers\.claude\.medium\.effort is "ultra"/);
});

test('under a ceiling, the model and the effort both come from the capped tier', () => {
  const tiers = { low: 'l', medium: { model: 'm', effort: 'low' }, high: { model: 'h', effort: 'max' } };
  const rows = [
    ['medium', 'high', ['medium', 'm', 'low']],
    ['low', 'high', ['low', 'l', null]],
    ['high', 'high', ['high', 'h', 'max']],
    ['medium', 'low', ['low', 'l', null]],
  ];
  for (const [ceiling, wanted, expected] of rows) assert.deepEqual(spawnOf(on('claude', tiers, { ceiling }), 'claude', wanted), expected, `${wanted} under ${ceiling}`);
});

// ------------------------------------------------------------------------------------------------- the tier hook

function hook(t, { global = {}, project, input, host = 'claude' }) {
  const dir = makeRepo(t);
  const home = path.join(dir, '.git', 'home');
  writeFiles(home, { 'global.json': JSON.stringify(global) });
  if (project) writeFiles(dir, { '.somi/config.json': JSON.stringify(project) });
  const r = spawnSync(process.execPath, [path.join(REPO, 'hooks', 'pre-tool', 'apply-tier.mjs')], {
    input: JSON.stringify({ tool_name: 'Agent', tool_input: { prompt: 'x', ...input } }), encoding: 'utf8', cwd: dir,
    env: { PATH: process.env.PATH, HOME: home, SOMI_GLOBAL_CONFIG: path.join(home, 'global.json'), CLAUDE_PROJECT_DIR: dir, SOMI_HOST: host },
  });
  assert.equal(r.status, 0, r.stderr);
  // With nothing to change the hook prints nothing, and the call goes through as it was.
  return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.updatedInput : { prompt: 'x', ...input };
}

test('on Claude Code a worker or reviewer starts with its tier\'s effort, whatever the session passed', (t) => {
  const HIGH = on('claude', { high: { model: 'opus', effort: 'xhigh' } });
  const MEDIUM = on('claude', { medium: { effort: 'max' } });
  const LOW = on('claude', { medium: { model: 'theirs', effort: 'low' }, high: { model: 'theirs', effort: 'low' } });
  const [worker, reviewer, security] = ['somi:somi-worker-high', 'somi:somi-reviewer', 'somi:somi-security-reviewer'].map((subagent_type) => ({ subagent_type }));
  const asked = { ...security, prompt: `${ASKED_SECURITY_REVIEW}\n\nReview.` };
  const rows = [
    ['a worker gets both', { global: HIGH, input: worker }, ['opus', 'xhigh']],
    ['a model name sets no effort', { global: on('claude', { high: 'opus' }), input: worker }, ['opus', undefined]],
    ['a session\'s own effort is replaced', { global: HIGH, input: { ...worker, effort: 'low', model: 'haiku' } }, ['opus', 'xhigh']],
    ['also when only the effort differs', { global: HIGH, input: { ...worker, effort: 'low', model: 'opus', run_in_background: false } }, ['opus', 'xhigh']],
    ['an effort that is not one is not passed on', { global: on('claude', { high: { model: 'opus', effort: '--ultra' } }), input: worker }, ['opus', undefined]],
    ['a project may set its workers\' effort', { project: HIGH, input: worker }, ['opus', 'xhigh']],
    ['a reviewer gets its tier\'s effort', { global: MEDIUM, input: reviewer }, ['sonnet', 'max']],
    ['and so does the security reviewer', { global: MEDIUM, input: security }, ['sonnet', 'max']],
    ['one the user asked for gets high\'s', { global: { tiers: { claude: { ...MEDIUM.tiers.claude, ...HIGH.tiers.claude } } }, input: asked }, ['opus', 'xhigh']],
    ['a project does not reach a reviewer\'s effort', { global: MEDIUM, project: LOW, input: reviewer }, ['sonnet', 'max']],
    ['nor set one where the user has none', { project: LOW, input: security }, ['sonnet', undefined]],
    ['a session does not set a reviewer\'s effort where the user has none', { input: { ...reviewer, effort: 'low', model: 'sonnet', run_in_background: false } }, ['sonnet', undefined]],
    ['but a worker keeps the session\'s where its tier has none', { input: { ...worker, effort: 'low' } }, ['opus', 'low']],
  ];
  for (const [name, call, [model, effort]] of rows) {
    const input = hook(t, call);
    assert.deepEqual([input.model, input.effort], [model, effort], name);
    assert.equal(Object.hasOwn(input, 'effort'), effort !== undefined, name);
  }
  assert.equal(hook(t, { global: HIGH, input: { subagent_type: 'general-purpose' } }).effort, undefined, 'another plugin\'s agent is left alone');
  const copilot = hook(t, { host: 'copilot', global: on('copilot', { high: { model: 'm', effort: 'high' } }), input: worker });
  assert.deepEqual([copilot.model, Object.hasOwn(copilot, 'effort')], ['m', false], 'Copilot documents no option for a worker\'s effort, so none is sent');
});

// ------------------------------------------------------------------------------------------------- launch and setup

const FLAG = { claude: '--effort', copilot: '--reasoning-effort' };

test('launch adds the effort of the conversation\'s tier under each host\'s own flag, unless the user passed it', () => {
  const rows = [
    ['claude', on('claude', { medium: { effort: 'xhigh' } }), [], ['--agent', 'somi:somi', '--model', 'sonnet', '--effort', 'xhigh']],
    ['claude', on('claude', { medium: 'sonnet' }), [], ['--agent', 'somi:somi', '--model', 'sonnet']],
    ['claude', on('claude', { medium: { effort: 'ultra' } }), [], ['--agent', 'somi:somi', '--model', 'sonnet']],
    ['claude', on('claude', { medium: { effort: 'xhigh' } }), ['--effort', 'low'], ['--agent', 'somi:somi', '--model', 'sonnet', '--effort', 'low']],
    ['claude', on('claude', { medium: { effort: 'xhigh' } }), ['--effort=low'], ['--agent', 'somi:somi', '--model', 'sonnet', '--effort=low']],
    ['claude', on('claude', { low: { effort: 'low' }, high: { effort: 'max' } }, { main: 'high' }), [], ['--agent', 'somi:somi', '--model', 'opus', '--effort', 'max']],
    ['claude', on('claude', { low: { effort: 'low' }, high: { effort: 'max' } }, { main: 'high', ceiling: 'low' }), [], ['--agent', 'somi:somi', '--model', 'haiku', '--effort', 'low']],
    ['copilot', on('copilot', { medium: { model: 'm', effort: 'minimal' } }), [], ['--agent', 'somi:somi', '--model', 'm', '--reasoning-effort', 'minimal', '--experimental']],
    ['copilot', on('copilot', { medium: { effort: 'none' } }), [], ['--agent', 'somi:somi', '--reasoning-effort', 'none', '--experimental']],
    ['copilot', on('copilot', { medium: { model: 'm', effort: 'high' } }), ['--reasoning-effort', 'low'], ['--agent', 'somi:somi', '--model', 'm', '--experimental', '--reasoning-effort', 'low']],
    ['copilot', on('copilot', { medium: 'm' }), [], ['--agent', 'somi:somi', '--model', 'm', '--experimental']],
  ];
  // The order of SoMi's own flags is its own business: each flag is compared with its value, and what the user passed stays last.
  const pairs = (args) => args.join(' ').split(/ (?=--)/).sort();
  for (const [host, config, extra, expected] of rows) {
    const { args } = launchPlan({ host, config, extra });
    assert.deepEqual(pairs(args), pairs(expected), `${host} ${mainTier(config)} ${JSON.stringify(config)} ${extra.join(' ')}`);
    assert.deepEqual(args.slice(args.length - extra.length), extra);
  }
});

test('setup writes the effort to the Claude agent file, and the start command it prints carries the flag on both hosts', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'somi-setup-effort-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  // [host, the medium tier, the effort the agent file holds, the effort the start command holds]
  const rows = [
    ['claude', { model: 'sonnet', effort: 'xhigh' }, 'xhigh', 'xhigh'],
    ['claude', { effort: 'low' }, 'low', 'low'],
    ['claude', 'sonnet', null, null],
    ['claude', { model: 'sonnet', effort: 'ultra' }, null, null],
    ['copilot', { model: 'm', effort: 'high' }, null, 'high'],
    ['copilot', 'm', null, null],
  ];
  for (const [host, medium, inFile, inStart] of rows) {
    const name = `${host} ${JSON.stringify(medium)}`;
    const result = setupAgent({ host, config: on(host, { medium }), pluginRoot: REPO, env: { PATH: process.env.PATH }, home });
    assert.equal(result.written, true, name);
    const header = /^---\n([\s\S]*?)\n---\n/.exec(fs.readFileSync(result.file, 'utf8'))[1].split('\n');
    assert.deepEqual(header.filter((l) => /effort/i.test(l)), inFile ? [`effort: ${inFile}`] : [], name);
    assert.ok(header.some((l) => l.startsWith('model: ')), name);
    assert.equal(result.start, `${host} --agent somi-main${inStart ? ` ${FLAG[host]} ${inStart}` : ''}`, name);
  }
});

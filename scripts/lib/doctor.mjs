// doctor.mjs: is the security boundary actually there? Reading settings is not proof, so the verdict comes from the vendor's own
// probes, run inside the agent's shell: writing to the home directory and reaching the network directly must both fail.
// Settings only add warnings about strictness. Run it from the agent, because a shell the user typed bypasses the sandbox.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { copilotExtensionFile, copilotWorkflowsOn, projectExtensionWarnings } from './init.mjs';
import { LINTERS } from './quality/lint.mjs';
import { resolveLint } from './quality/lint-settings.mjs';
import { ignoredEfforts, mainTier, resolveSpawn } from './tiers.mjs';

const WSL_REMEDY = 'Native Windows has no OS sandbox for agents. Run the agent inside WSL2 and run this again there.';

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

// Later files win, as they do on Claude Code: user, then project, then local.
const claudeSettingsFiles = (root, home, env) => {
  const dir = env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');
  return [path.join(dir, 'settings.json'), path.join(root, '.claude', 'settings.json'), path.join(root, '.claude', 'settings.local.json')];
};

export function sandboxSettings({ host, root, home = os.homedir(), env = process.env }) {
  if (host === 'copilot') {
    const dir = env.COPILOT_HOME || path.join(home, '.copilot');
    return readJson(path.join(dir, 'settings.json'))?.sandbox ?? null;
  }
  let merged = null;
  for (const f of claudeSettingsFiles(root, home, env)) {
    const s = readJson(f)?.sandbox;
    if (s && typeof s === 'object') merged = { ...merged, ...s };
  }
  return merged;
}

export function settingsWarnings(host, s) {
  if (!s || s.enabled !== true) return ['the sandbox is not enabled in settings'];
  const warnings = [];
  if (host === 'claude') {
    if (s.failIfUnavailable !== true) warnings.push('sandbox.failIfUnavailable is not true, so a missing sandbox silently runs commands unsandboxed');
    if (s.allowUnsandboxedCommands !== false) warnings.push('sandbox.allowUnsandboxedCommands is not false, so a command can retry outside the sandbox');
  } else {
    if (s.allowBypass !== false) warnings.push('sandbox.allowBypass is not false, so a command can ask to retry outside the sandbox (enforceable only through managed settings)');
    warnings.push('the Copilot CLI sandbox is in public preview and allows outbound internet by default; set host rules with /sandbox');
  }
  return warnings;
}

// Claude Code's advisor lets the session consult a stronger model with the whole conversation. Doctor only reports it: the last settings
// file that sets advisorModel wins, and a value that is not a non-empty string, like an unreadable file, reads as no advisor.
const MAX_ADVISOR = 100;
function advisorSetting({ root, home = os.homedir(), env = process.env }) {
  if (env.CLAUDE_CODE_DISABLE_ADVISOR_TOOL === '1') return 'disabled';
  let model = null;
  for (const f of claudeSettingsFiles(root, home, env)) {
    const s = readJson(f);
    if (s && typeof s === 'object' && Object.hasOwn(s, 'advisorModel')) model = s.advisorModel;
  }
  // A cut that lands inside a two-unit character drops the half it would leave.
  return typeof model === 'string' && model ? model.slice(0, MAX_ADVISOR).replace(/[\uD800-\uDBFF]$/, '') : null;
}

// With no advisor, and a high tier stronger than the session's own, the advisor is worth naming. It advises and never fails anything.
function advisorWarnings(config, advisor) {
  if (advisor !== null) return [];
  const high = resolveSpawn(config, 'claude', 'high').model;
  if (!high || high === resolveSpawn(config, 'claude', mainTier(config)).model) return [];
  return [`no advisor is set: \`/advisor ${high}\` lets the session consult a stronger model with the whole conversation, where a high-tier worker starts without it; the advisor is experimental and works on the Anthropic API only`];
}

const defaultExec = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8', timeout: 20000 });

// A tier with no model runs on the session's, so its spend is not where the config says. Worth saying, not failing over.
export function tierWarnings(config, host) {
  const unmapped = ['low', 'medium', 'high'].filter((t) => !resolveSpawn(config, host, t).enforced);
  return unmapped.length ? [`no model is set for tier ${unmapped.join(', ')} on ${host}, so those workers run on the session's model; set them under tiers.${host} in config`] : [];
}

// An effort the host does not take is ignored, so the tier runs on the host's own choice. The user's own file is read as well as the
// combined config, because it alone sets a reviewer's effort. The value comes from a file, so it is quoted and cut short.
const MAX_VALUE = 40;
function effortWarnings(host, ...configs) {
  const said = configs.flatMap((config) => ignoredEfforts(config, host)).map(({ tier, effort, takes }) => `tiers.${host}.${tier}.effort is ${JSON.stringify(effort).slice(0, MAX_VALUE)}, which is ignored: ${host} takes ${takes.join(', ')}`);
  return [...new Set(said)];
}

// A linter that needs a tool this machine lacks is skipped by the gate with a warning, so its files pass unlinted. Doctor says the same.
function lintWarnings(globalConfig) {
  if (!resolveLint({ global: globalConfig }).lint.enabled) return [];
  return LINTERS.map((linter) => linter.unavailable?.()).filter(Boolean);
}

// Under Auto, Copilot CLI gives every subagent the model Auto chose and ignores the agent's own, so tiers do nothing there.
export function autoWarnings(host, { home = os.homedir(), env = process.env } = {}) {
  if (host !== 'copilot') return [];
  const model = env.COPILOT_MODEL || readJson(path.join(env.COPILOT_HOME || path.join(home, '.copilot'), 'settings.json'))?.model;
  return String(model ?? '').toLowerCase() === 'auto' ? ['the session model is Auto, so Copilot CLI ignores the model on every subagent and tiers do nothing; start with `somi setup`'] : [];
}

// An earlier somi init wrote the hooks into the project. Copilot CLI now runs the plugin's own, so with that file every hook runs twice.
export function duplicateHookWarnings(root) {
  const file = path.join(root, '.github', 'hooks', 'somi.json');
  return fs.existsSync(file) ? [`${file} was written by an earlier somi init, and Copilot CLI now runs the plugin's own hooks, so every SoMi hook runs twice; delete that file`] : [];
}

// The session-start hook writes the user's copy, so none there means the hooks did not run or the global config turned it off. Only the
// global config says it is off, as only it can turn it off.
export function copilotWorkflowWarnings(host, root, { config = {}, home = os.homedir(), env = process.env } = {}) {
  if (host !== 'copilot' || !copilotWorkflowsOn(config)) return [];
  const missing = fs.existsSync(copilotExtensionFile(env, home)) ? [] : [`${copilotExtensionFile(env, home)} is missing, so /somi-deliver has no workflow to run; start a new session, or run \`somi init --host copilot\``];
  return [...missing, ...projectExtensionWarnings(root)];
}

// A plugin's hooks can fail to load without any error. The audit hook runs on every tool call, so a log with nothing recent means none of them ran.
export function hookWarnings(root, { now = Date.now(), env = process.env } = {}) {
  const log = env.SOMI_AUDIT_LOG || path.join(root, '.somi', 'audit.log');
  try { if (now - fs.statSync(log).mtimeMs < 3600000) return []; } catch { /* no log is the same answer as an old one */ }
  return ['no hook has logged a tool call here in the last hour, so the tripwire hooks may not be running on this host; run this from inside an agent session, and check that the SoMi plugin is enabled'];
}

export function runDoctor({ root, host, config = {}, globalConfig = {}, platform = process.platform, env = process.env, home = os.homedir(), exec = defaultExec, removeFile = fs.rmSync, pid = process.pid }) {
  if (platform === 'win32') return { ok: false, verdict: 'FAIL', host, remedy: WSL_REMEDY, probes: [], warnings: [] };
  const probePath = path.join(home, `.somi-sandbox-probe-${pid}`);
  const touch = exec('touch', [probePath]);
  const curl = exec('curl', ['--noproxy', '*', '--silent', '--max-time', '8', '--output', '/dev/null', 'https://example.com']);
  if (touch.status === 0) { try { removeFile(probePath, { force: true }); } catch { /* the probe file is empty; the verdict stands */ } }
  const absent = (r) => r.error?.code === 'ENOENT';
  const probes = [
    { name: 'home-write', blocked: touch.status !== 0 && !absent(touch), detail: absent(touch) ? 'touch is not installed, so this was not verified' : undefined },
    { name: 'direct-network', blocked: curl.status !== 0 && !absent(curl), detail: absent(curl) ? 'curl is not installed, so this was not verified' : undefined },
  ];
  const ok = probes.every((p) => p.blocked);
  const advisor = host === 'claude' ? advisorSetting({ root, home, env }) : undefined;
  return {
    ok, verdict: ok ? 'PASS' : 'FAIL', host, probes, ...(host === 'claude' ? { advisor } : {}),
    warnings: [...settingsWarnings(host, sandboxSettings({ host, root, home, env })), ...tierWarnings(config, host), ...effortWarnings(host, config, globalConfig), ...lintWarnings(globalConfig), ...autoWarnings(host, { home, env }), ...hookWarnings(root, { env }), ...duplicateHookWarnings(root), ...copilotWorkflowWarnings(host, root, { config: globalConfig, home, env }), ...(host === 'claude' ? advisorWarnings(config, advisor) : [])],
    remedy: ok ? undefined : 'Enable the sandbox: `somi doctor --profile` prints the settings to merge into the host\'s own. Then check again from inside an agent session, because a command typed at a `!` prompt usually bypasses the sandbox.',
  };
}

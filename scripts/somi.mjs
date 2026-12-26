#!/usr/bin/env node
// somi: the command line behind SoMi's tools. Every state write happens inside these commands.
//
// Usage and exit codes are in USAGE below, which `somi --help` prints.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { advise, somiCommand } from './lib/advisor.mjs';
import { runCheck } from './lib/check.mjs';
import { ConfigFileError, globalConfigPath, loadConfig, readConfigFile } from './lib/config-files.mjs';
import { duplicateHookWarnings, runDoctor } from './lib/doctor.mjs';
import { changedPaths, listFiles, repoRoot, stateIsTracked } from './lib/git-tree.mjs';
import { comparison } from './lib/quality/compare.mjs';
import { copilotHomeExists, installCopilotExtension, projectExtensionWarnings } from './lib/init.mjs';
import { LAUNCH_HOSTS, launchPlan, spawnPlan } from './lib/launch.mjs';
import { briefStatus, closeBrief, readBrief, saveBrief } from './lib/brief.mjs';
import { addToLedger, readLedger } from './lib/ledger.mjs';
import { lintersCommand } from './lib/linters.mjs';
import { migrate } from './lib/migrate.mjs';
import { lastCheck, migratedFindings, pullRequest } from './lib/pr.mjs';
import { PAUSED_EXIT, activePause, askPause, clearPause, pauseView, readPause, resumePause, saveCheckpoint, saveNote } from './lib/pause.mjs';
import { closePlan, markMilestoneDone, planStatus, savePlan } from './lib/plan.mjs';
import { ReviewInputError } from './lib/policy.mjs';
import { CHANGE_SCOPES, SCOPES, limitsFor, resolveForbidden, resolveLimits } from './lib/quality/limits.mjs';
import { LINT_DEFAULTS, resolveLint } from './lib/quality/lint-settings.mjs';
import { repoQuality } from './lib/quality/repo.mjs';
import { qualityGate } from './lib/quality/gate.mjs';
import { readReviews, recordReviews, sensitiveReviewPlan } from './lib/reviews.mjs';
import { repositoryOffer } from './lib/clang-tidy-offer.mjs';
import { runCommand } from './lib/run-commands.mjs';
import { stepsCommand } from './lib/run-steps.mjs';
import { setupAgent } from './lib/setup.mjs';
import { ShardError, confirmProjectShards, listShards, slot, unslot } from './lib/shards.mjs';
import { StateError, statePaths, writeStateFile } from './lib/state.mjs';
import { detectHost } from './lib/tiers.mjs';
import { renderStatus } from './lib/views.mjs';

// What `somi --help` and `somi <command> --help` print. Agents read this, so each line names every option the command parses.
const USAGE = [
  ['route', 'somi route <request> [--hint ROUTE] [--sensitive]       what a request should run as, at which tier'],
  ['review', 'somi review [--always] [--security] [--staged] [--sensitive] [--base REF] which reviewers a change needs'],
  ['review', 'somi review --record [--input FILE] [--tree T]          records what reviewers returned, from stdin by default'],
  ['check', 'somi check [--full] [--scope commit|pr]                 the fast pre-commit gate; --full is the push gate'],
  ['quality', 'somi quality [--scope pr|commit|repo] [--from REF | --base REF [--head REF]] [--benchmark]   the quality gate: the branch, a commit, the whole codebase, or a pull request by its revisions'],
  ['status', 'somi status                                             the plan, brief, ledger, reviews and last check'],
  ['pr', 'somi pr [--base REF] [--unreviewed]                     writes the pull request text; a change that needed a review and has none is refused'],
  ['plan', 'somi plan | --done N | --close                          saves the plan text from stdin, marks a milestone done, or ends the plan'],
  ['brief', 'somi brief | --show | --close                           saves the brief from stdin, shows it, or ends it'],
  ['pause', 'somi pause [--note TEXT] [--save FILE] | --status       asks running work to stop at a safe point; --status exits 3 while one is asked'],
  ['resume', 'somi resume [--clear]                                   marks the pause resumed and shows what it holds; --clear removes it'],
  ['run', 'somi run <command>...                                   runs each shell command in turn from the repository root and prints its exit code, for a check of the staged workflow'],
  ['steps', 'somi steps <run id>                                     the time and tokens each step of a staged run took, on Claude Code'],
  ['setup', 'somi setup [--host claude|copilot]                      makes SoMi the session agent, on the model set for its tier'],
  ['slot', 'somi slot <step> <plugin:component> [--mode read|write] [--project] | --list | --remove | --confirm'],
  ['ledger', 'somi ledger --kind decision|constraint|pointer --text T'],
  ['migrate', 'somi migrate                                            imports what is still open from a 4.x .somi/ tree'],
  ['doctor', 'somi doctor [--host claude|copilot] [--profile]         checks the setup and the sandbox; --profile prints the sandbox profile'],
  ['linters', 'somi linters [install|decline]                          shows the quality gate\'s linters and whether each can run here; install downloads clang-tidy, for C++, and decline stops SoMi from offering it'],
  ['init', 'somi init [--host copilot]                              registers the staged workflow with Copilot CLI, once for every project'],
  ['launch', 'somi launch claude|copilot [args...]                    starts the host with SoMi\'s agent, on the model set for its tier'],
];
const EXIT_CODES = 'Exit codes: 0 done, 1 a check, the doctor or the pull request gate failed, 64 the request was refused.';
const HELP_FLAGS = new Set(['--help', '-h']);

const usageOf = (command) => USAGE.filter(([name]) => !command || name === command).map(([, line]) => line);

function help(command) {
  const lines = usageOf(command);
  const head = command ? '' : 'somi: the command line behind SoMi\'s tools. `somi <command> --help` shows one command.\n\n';
  process.stdout.write(`${head}${lines.join('\n')}\n\n${EXIT_CODES}\n`);
  return 0;
}

// A help flag counts only before `--`, and for launch only right after it, since the rest of launch's arguments belong to the host.
function wantsHelp(command, args) {
  if (command === 'launch') return HELP_FLAGS.has(args[0]);
  const end = args.indexOf('--');
  return (end === -1 ? args : args.slice(0, end)).some((a) => HELP_FLAGS.has(a));
}

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function makeContext(cwd = process.cwd(), env = process.env) {
  const root = repoRoot(cwd);
  if (!env.SOMI_STATE_DIR && stateIsTracked(root)) throw new StateError('.somi/state is committed to this repository, so SoMi will not trust it. Stop tracking it with `git rm -r --cached .somi/state`.');
  let layers = [];
  let config = {};
  try {
    const loaded = loadConfig(root, env);
    layers = [loaded.global.config, loaded.project.config];
    config = loaded.config;
  } catch (e) {
    if (!(e instanceof ConfigFileError)) throw e;
    process.stderr.write('somi: ignoring an unreadable config file; built-in signals still apply\n');
  }
  return { root, env, config, configLayers: layers, host: detectHost(env), now: () => env.SOMI_CLOCK || new Date().toISOString().replace(/\.\d{3}Z$/, 'Z') };
}

const print = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);

function checkAndRecord(ctx, { full = false, scope } = {}) {
  const result = runCheck({ root: ctx.root, env: ctx.env, full, ...(scope ? { scope } : {}) });
  writeStateFile(ctx.root, statePaths(ctx.root, ctx.env).check, `${JSON.stringify({ at: ctx.now(), tree: result.tree, ok: result.ok, full })}\n`, ctx.env);
  return result;
}


function review(ctx, args) {
  const { values } = parseArgs({ args, options: { record: { type: 'boolean' }, input: { type: 'string' }, tree: { type: 'string' }, base: { type: 'string' }, always: { type: 'boolean' }, security: { type: 'boolean' }, staged: { type: 'boolean' }, sensitive: { type: 'boolean' } } });
  if (!values.record) return print(sensitiveReviewPlan(ctx, values));
  let reviews;
  try { reviews = JSON.parse(fs.readFileSync(values.input ?? 0, 'utf8')); } catch { throw new ReviewInputError('the reviews are not valid JSON'); }
  return print(recordReviews(ctx, { reviews, base: values.base, tree: values.tree, always: values.always, security: values.security, sensitive: values.sensitive }));
}

function pr(ctx, args) {
  const { values } = parseArgs({ args, options: { base: { type: 'string' }, unreviewed: { type: 'boolean' } } });
  const result = pullRequest(ctx, { base: values.base, unreviewed: values.unreviewed });
  if (!result.ok) {
    process.stderr.write(`somi: ${result.why.replace('pass unreviewed', 'pass --unreviewed')}\n`);
    return 1;
  }
  process.stdout.write(result.text);
  return 0;
}

// The quality gate. --scope pr, the default, scores the work since this branch left the shared history, uncommitted files included, as
// the review check sees it. --scope commit scores what a commit adds to the last one. --scope repo reports on the whole codebase as it
// stands, worst first, for a cleanup or a refactor. --benchmark scores with the default limits and
// counts an agent's own exemptions as violations. --base, with --head or the working tree, scores a pull request by its own revisions,
// as a hosted review's checkout needs: such a checkout has no default branch to find the base from.
async function quality(ctx, args) {
  const { values } = parseArgs({ args, options: { from: { type: 'string' }, scope: { type: 'string' }, benchmark: { type: 'boolean' }, base: { type: 'string' }, head: { type: 'string' } } });
  const scope = values.scope ?? 'pr';
  if (!SCOPES.includes(scope)) throw new StateError(`quality takes --scope ${SCOPES.join(', ')}`);
  const { from, to, revisions } = comparison(ctx.root, { scope, from: values.from, base: values.base, head: values.head });
  const { limits, level, ignored } = values.benchmark ? { limits: limitsFor(scope), level: 'strict', ignored: [] } : resolveLimits({ global: ctx.configLayers[0], project: ctx.configLayers[1], scope });
  const lint = values.benchmark ? LINT_DEFAULTS : resolveLint({ global: ctx.configLayers[0], project: ctx.configLayers[1] }).lint;
  if (scope === 'repo') {
    const report = await repoQuality(ctx.root, { rev: to, limits, lint, now: ctx.now() });
    print({ ...report, scope, level, tree: to, ...(ignored.length ? { ignored_config: ignored } : {}) });
    return report.ok ? 0 : 1;
  }
  const rules = values.benchmark ? { forbid: [], ignored: [] } : resolveForbidden({ global: ctx.configLayers[0], project: ctx.configLayers[1] });
  const result = await qualityGate(ctx.root, { from, to, limits, lint, forbid: rules.forbid, now: ctx.now(), mode: values.benchmark ? 'benchmark' : 'project', repoFiles: listFiles(ctx.root, to) });
  const notApplied = [...ignored, ...rules.ignored];
  const changed = changedPaths(ctx.root, from, to);
  // A pull request named by its revisions with nothing between them was compared wrongly or not at all, so it fails rather than pass.
  const ok = result.ok && !(revisions && changed.count === 0);
  print({ ...result, ok, scope, level, from, to, revisions, changed, ...(notApplied.length ? { ignored_config: notApplied } : {}) });
  return ok ? 0 : 1;
}

function plan(ctx, args) {
  const { values } = parseArgs({ args, options: { done: { type: 'string' }, close: { type: 'boolean' } } });
  if (values.close) return print(closePlan(ctx.root, ctx.env));
  if (values.done !== undefined) return print(markMilestoneDone(ctx.root, Number(values.done)));
  return print({ saved: savePlan(ctx.root, fs.readFileSync(0, 'utf8')), ...planStatus(ctx.root) });
}

// resume marks the pause resumed and keeps what it holds, so a start that fails can be tried again; --clear removes it.
function resume(ctx, args) {
  const { values } = parseArgs({ args, options: { clear: { type: 'boolean' } } });
  const p = values.clear ? clearPause(ctx.root, ctx.env) : resumePause(ctx.root, { env: ctx.env, now: ctx.now });
  return printed(p ? { resumed: true, cleared: Boolean(values.clear), ...pauseView(p) } : { resumed: false, paused: false });
}

function pause(ctx, args) {
  const { values } = parseArgs({ args, options: { status: { type: 'boolean' }, note: { type: 'string' }, save: { type: 'string' } } });
  if (values.status) { const p = activePause(ctx.root, ctx.env); print({ paused: Boolean(p), ...pauseView(p) }); return p ? PAUSED_EXIT : 0; }
  if (values.note === undefined && values.save === undefined) return printed({ paused: true, ...pauseView(askPause(ctx.root, { env: ctx.env, now: ctx.now })) });
  if (values.note !== undefined) saveNote(ctx.root, values.note, { env: ctx.env });
  if (values.save !== undefined) saveCheckpoint(ctx.root, fs.readFileSync(values.save, 'utf8'), { env: ctx.env });
  return printed({ paused: true, ...pauseView(readPause(ctx.root, ctx.env)) });
}

const briefOf = (root) => { const open = readBrief(root); return open ? briefStatus(open) : null; };

function brief(ctx, args) {
  const { values } = parseArgs({ args, options: { show: { type: 'boolean' }, close: { type: 'boolean' } } });
  if (values.close) return print(closeBrief(ctx.root, ctx.env));
  if (values.show) { const open = readBrief(ctx.root); return print(open ? { ...briefStatus(open), text: open.text } : { brief: null }); }
  return print(saveBrief(ctx.root, fs.readFileSync(0, 'utf8'), ctx.env));
}

// The probes do not need a repository, and a broken config is reported by the commands that need it.
function doctor(args) {
  const { values } = parseArgs({ args, options: { host: { type: 'string' }, profile: { type: 'boolean' } } });
  const host = values.host === 'claude' || values.host === 'copilot' ? values.host : detectHost();
  if (values.profile) {
    process.stdout.write(fs.readFileSync(path.join(PLUGIN_ROOT, 'profiles', `${host}.json`), 'utf8'));
    return 0;
  }
  let root = process.cwd();
  try { root = repoRoot(root); } catch { /* not in a repository */ }
  let loaded = null;
  try { loaded = loadConfig(root); } catch { /* reported elsewhere */ }
  const report = runDoctor({ root, host, config: loaded?.config ?? {}, globalConfig: loaded?.global.config ?? {} });
  print(report);
  return report.ok ? 0 : 1;
}

function slotCommand(ctx, args) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { mode: { type: 'string' }, project: { type: 'boolean' }, list: { type: 'boolean' }, remove: { type: 'boolean' }, confirm: { type: 'boolean' } } });
  const [step, ref] = positionals;
  if (values.list) print(listShards({ root: ctx.root, env: ctx.env }).map(({ step: s, ref: r, kind, mode, scope, state }) => ({ step: s, ref: r, kind, mode, scope, state })));
  else if (values.confirm) print(confirmProjectShards({ root: ctx.root, env: ctx.env }));
  else if (values.remove) print(unslot({ root: ctx.root, step, ref, project: values.project, env: ctx.env }));
  else print(slot({ root: ctx.root, step, ref, mode: values.mode, project: values.project, env: ctx.env, now: ctx.now() }));
  return 0;
}

// The session-start hook does this on its own, so init is for a session that started before the plugin was installed. Without --host it
// finds Copilot CLI by its environment or its folder, and on Claude Code it has nothing to do.
const RELOAD = 'A file that is current is not yet a loaded extension. In the open session, reload extensions (the extensions reload tool) to register the workflow without losing the conversation, or start a new session or /clear. Copilot runs workflows in experimental mode: start with --experimental, or turn it on with /experimental.';
function initCommand(ctx, args) {
  const { values } = parseArgs({ args, options: { host: { type: 'string' } } });
  if (values.host !== undefined && values.host !== 'copilot' && values.host !== 'claude') throw new StateError('init takes --host copilot or --host claude');
  // An explicit SOMI_HOST wins; the folder is only a guess for when nothing says which host this is.
  const named = ctx.env.SOMI_HOST === 'claude' || ctx.env.SOMI_HOST === 'copilot';
  const host = values.host ?? (detectHost(ctx.env) === 'copilot' || (!named && copilotHomeExists(ctx.env)) ? 'copilot' : 'claude');
  if (host === 'claude') { print({ host, extension: null, workflows: 'The Claude Code plugin needs no setup.' }); return 0; }
  const extension = installCopilotExtension({ pluginRoot: PLUGIN_ROOT, env: ctx.env });
  const warnings = [...duplicateHookWarnings(ctx.root), ...projectExtensionWarnings(ctx.root)];
  print({ host, extension, workflows: RELOAD, ...(warnings.length ? { warnings } : {}) });
  return extension.written || extension.current ? 0 : 1;
}

function globalConfig() {
  const file = globalConfigPath();
  try { return (file && readConfigFile(file)) ?? {}; } catch (e) {
    if (!(e instanceof ConfigFileError)) throw e;
    process.stderr.write('somi: ignoring an unreadable global config; the built-in tiers apply\n');
    return {};
  }
}

// The host owns the terminal while it runs. Ctrl-C reaches it from the terminal directly, so this process only waits for it.
function launch(args) {
  const [host, ...extra] = args;
  if (!LAUNCH_HOSTS.includes(host)) throw new StateError(`launch takes ${LAUNCH_HOSTS.join(' or ')}, then any arguments for it`);
  const plan = launchPlan({ host, config: globalConfig(), extra });
  for (const w of plan.warnings) process.stderr.write(`somi: ${w}\n`);
  const run = spawnPlan(plan.command, plan.args);
  if (!run) throw new StateError(`${host} is not on the PATH`);
  for (const sig of ['SIGINT', 'SIGQUIT']) process.on(sig, () => {});
  return new Promise((resolve, reject) => {
    const child = spawn(run.file, run.args, { stdio: 'inherit', ...run.options });
    for (const sig of ['SIGTERM', 'SIGHUP']) process.on(sig, () => child.kill(sig));
    child.on('error', (e) => reject(e.code === 'ENOENT' ? new StateError(`${host} is not on the PATH`) : e));
    child.on('exit', (code, signal) => resolve(code ?? 128 + (os.constants.signals[signal] ?? 0)));
  });
}

async function linters(args) {
  const { code, out, err } = await lintersCommand(args, usageOf('linters').join('\n'));
  process.stdout.write(out);
  process.stderr.write(err);
  return code;
}

const printed = (value, ok = true) => { print(value); return ok ? 0 : 1; };

// Each command takes the project context and its own arguments, and returns the exit code.
const COMMANDS = {
  route: (ctx, args) => {
    const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { hint: { type: 'string' }, sensitive: { type: 'boolean' } } });
    return printed(advise(ctx, { request: positionals.join(' '), hint: values.hint, sensitive: values.sensitive }));
  },
  review: (ctx, args) => { review(ctx, args); return 0; },
  quality,
  check: (ctx, args) => {
    const { values } = parseArgs({ args, options: { full: { type: 'boolean' }, scope: { type: 'string' } } });
    if (values.scope !== undefined && !CHANGE_SCOPES.includes(values.scope)) throw new StateError(`check takes --scope ${CHANGE_SCOPES.join(' or ')}`);
    const result = checkAndRecord(ctx, { full: values.full, scope: values.scope });
    return printed(result, result.ok);
  },
  status: (ctx) => {
    process.stdout.write(renderStatus({ plan: planStatus(ctx.root), brief: briefOf(ctx.root), ledger: readLedger(ctx.root, ctx.env), reviews: readReviews(ctx.root, ctx.env), check: lastCheck(ctx.root, ctx.env), migrated: migratedFindings(ctx.root, ctx.env) }));
    return 0;
  },
  pr,
  plan: (ctx, args) => { plan(ctx, args); return 0; },
  brief: (ctx, args) => { brief(ctx, args); return 0; },
  pause,
  resume,
  run: async (ctx, args) => printed(await runCommand(ctx.root, args)),
  setup: (ctx, args) => {
    const { values } = parseArgs({ args, options: { host: { type: 'string' } } });
    const result = setupAgent({ host: values.host === 'claude' || values.host === 'copilot' ? values.host : ctx.host, config: ctx.config, pluginRoot: PLUGIN_ROOT, env: ctx.env });
    const offer = repositoryOffer(somiCommand, ctx);
    return printed({ ...result, ...(offer ? { offer } : {}) }, result.written);
  },
  slot: slotCommand,
  ledger: (ctx, args) => {
    const { values } = parseArgs({ args, options: { kind: { type: 'string' }, text: { type: 'string' } } });
    return printed(addToLedger(ctx.root, { kind: values.kind, text: values.text }, ctx.env));
  },
  migrate: (ctx) => printed(migrate({ root: ctx.root, env: ctx.env, now: ctx.now })),
  init: initCommand,
};

// These need no project context: the doctor's probes, the linters, launch and a run's steps work anywhere.
const WITHOUT_PROJECT = { doctor, linters, launch, steps: (args) => printed(stepsCommand(args)) };

function main(argv) {
  const [command, ...args] = argv;
  if (HELP_FLAGS.has(command)) return help();
  if (command === 'help') return help(USAGE.some(([name]) => name === args[0]) ? args[0] : undefined);
  const known = command !== undefined && (Object.hasOwn(WITHOUT_PROJECT, command) || Object.hasOwn(COMMANDS, command));
  if (known && wantsHelp(command, args)) return help(command);
  if (Object.hasOwn(WITHOUT_PROJECT, command)) return WITHOUT_PROJECT[command](args);
  if (!known) throw new StateError('somi takes route, review, check, quality, status, pr, plan, brief, pause, resume, run, steps, setup, slot, ledger, migrate, doctor, linters, init or launch; `somi --help` shows how');
  return COMMANDS[command](makeContext(), args);
}

function fail(e) {
  const refused = e instanceof ReviewInputError || e instanceof StateError || e instanceof ShardError || e?.code?.startsWith?.('ERR_PARSE_ARGS');
  process.stderr.write(`somi: ${refused ? e.message : e.stack ?? e}\n`);
  process.exitCode = refused ? 64 : 70;
}

// Every command answers at once except the quality gate, which waits on its parser, an install, which waits on a download, and run, which
// waits on the commands it was given.
try {
  const code = main(process.argv.slice(2));
  if (code instanceof Promise) code.then((c) => { process.exitCode = c; }, fail); else process.exitCode = code;
} catch (e) { fail(e); }

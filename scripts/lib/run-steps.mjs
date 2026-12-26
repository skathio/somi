// run-steps.mjs: `somi steps`, the time and tokens each step of a staged run took. A workflow script has no clock, so this reads the record
// Claude Code keeps of every workflow run, at <config>/projects/<project>/<session>/workflows/<run id>.json. Copilot keeps none SoMi knows of.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { StateError } from './state.mjs';

const RUN_ID = /^wf_[A-Za-z0-9-]{1,64}$/;
const MAX_RECORD = 32 * 1024 * 1024;

const foldersIn = (dir) => { try { return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path.join(dir, d.name)); } catch { return []; } };

function recordFile(runId, env) {
  const projects = path.join(env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
  const files = foldersIn(projects).flatMap(foldersIn).map((session) => path.join(session, 'workflows', `${runId}.json`));
  return files.find((f) => fs.existsSync(f));
}

function readRecord(file) {
  if (fs.statSync(file).size > MAX_RECORD) throw new StateError('the record of that run is too large to read');
  try { return Object(JSON.parse(fs.readFileSync(file, 'utf8'))); } catch { throw new StateError('the record of that run is not JSON'); }
}

const count = (value) => (Number.isFinite(value) && value >= 0 ? value : null);
const minutes = (ms) => (count(ms) === null ? null : Math.round(ms / 6000) / 10);
const stepOf = (a) => ({ step: String(a.label ?? '').slice(0, 80), model: typeof a.model === 'string' ? a.model.slice(0, 80) : null, minutes: minutes(a.durationMs), tokens: count(a.tokens) });

/** The steps of one run, in the order they started, with its totals. A figure the host did not record is null. */
function runSteps(runId, env = process.env) {
  if (!RUN_ID.test(runId ?? '')) throw new StateError('steps takes the id of a workflow run, such as wf_1a2b3c4d-5e6');
  const file = recordFile(runId, env);
  if (!file) throw new StateError(`Claude Code has no record of a workflow run ${runId}; it writes one when the run ends`);
  const record = readRecord(file);
  const agents = (Array.isArray(record.workflowProgress) ? record.workflowProgress : []).filter((a) => a?.type === 'workflow_agent');
  return { run: runId, minutes: minutes(record.durationMs), tokens: count(record.totalTokens), steps: agents.map(stepOf) };
}

/** `somi steps <run id>`. */
export function stepsCommand(args) {
  const { positionals } = parseArgs({ args, allowPositionals: true });
  if (positionals.length !== 1) throw new StateError('steps takes one run id');
  return runSteps(positionals[0]);
}

/** What the session does with the record once a staged run returns, on the host that keeps one. */
export const stepsAdvice = (cmd, host) => (host === 'claude' ? ` Then run \`${cmd('steps <run id>')}\` with the id the Workflow tool gave, and add the total time and tokens and the slowest step in one line.` : '');

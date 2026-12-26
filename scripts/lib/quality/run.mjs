// quality/run.mjs: the quality gate as a step the synchronous commands can take. somi check and somi pr call it, and it runs the same
// somi quality a person would, so all three agree. A gate that cannot run is not a pass: its failure is reported as a violation.

import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../config-files.mjs';
import { QUALITY_TIMEOUT, resolveTimeout } from './limits.mjs';

const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'somi.mjs');
const MAX_SHOWN = 20;

/** The seconds the gate may run in this project, from the user's and the project's config. An unreadable config keeps the default. */
export function qualityTimeout(root, env = process.env) {
  try {
    const loaded = loadConfig(root, env);
    return resolveTimeout({ global: loaded.global.config ?? {}, project: loaded.project.config ?? {} }).seconds;
  } catch {
    return QUALITY_TIMEOUT.default;
  }
}

const timedOut = (seconds) => `the quality gate did not finish within ${seconds} s. To give it longer, set quality.timeout_seconds in your own config, up to ${QUALITY_TIMEOUT.max}; /somi-config can do it`;

const describe = (v) => {
  const where = `${v.file}:${v.line}${v.name ? ` ${v.name}` : ''}`;
  if (v.message) return `${v.rule} ${where}: ${v.message}`;
  if (v.rule === 'clone') return `clone ${where}: ${v.value} lines also at ${v.other.file}:${v.other.line}`;
  return `${v.rule} ${where}: ${v.value} over ${v.limit}${v.before !== undefined ? `, was ${v.before}` : ''}`;
};

/** The gate's own report for one scope, a pull request's base and head revisions when given, or { error } when it could not run, with
 * timed_out when it ran out of time. */
export function runQuality(root, { scope, base, head, env = process.env }) {
  const seconds = qualityTimeout(root, env);
  // The --name=value form keeps a revision that starts with a dash a value, never an option.
  const revisions = [...(base === undefined ? [] : [`--base=${base}`]), ...(head === undefined ? [] : [`--head=${head}`])];
  const r = spawnSync(process.execPath, [CLI, 'quality', '--scope', scope, ...revisions], { cwd: root, env, encoding: 'utf8', timeout: seconds * 1000, killSignal: 'SIGKILL', maxBuffer: 32 * 1024 * 1024 });
  return gateOutcome(r, seconds);
}

/** What one run of the gate's process means: its report, or { error } and, when it ran out of time, timed_out. */
export function gateOutcome(r, seconds) {
  if (r.error?.code === 'ETIMEDOUT') return { error: timedOut(seconds), timed_out: true };
  let result = null;
  try { result = JSON.parse(r.stdout); } catch { /* reported below */ }
  if (!result || (r.status !== 0 && r.status !== 1)) return { error: `the quality gate could not run: ${(r.stderr || r.error?.message || 'no output').trim().split('\n')[0].slice(0, 200)}` };
  return result;
}

/** Each violation as one line naming the rule, the place and the numbers, at most MAX_SHOWN of them. */
export function describeAll(violations, scope) {
  const lines = violations.map(describe);
  return lines.length > MAX_SHOWN ? [...lines.slice(0, MAX_SHOWN), `and ${lines.length - MAX_SHOWN} more: somi_quality with scope ${scope} lists them`] : lines;
}

/** { ok, failures: [line], warnings: n, unavailable: [linter], level } for one scope, where each failure names the rule, the place and the
 * numbers, and `unavailable` the linters this machine lacks, or { error }. */
export function qualityStep(root, { scope, env = process.env }) {
  const result = runQuality(root, { scope, env });
  if (result.error) return { ok: false, failures: [result.error], warnings: 0, error: result.error };
  return { ok: result.ok, failures: describeAll(result.violations, scope), warnings: result.warnings.length, unavailable: result.warnings.filter((w) => w.rule === 'lint-unavailable').map((w) => w.linter), level: result.level ?? 'strict' };
}

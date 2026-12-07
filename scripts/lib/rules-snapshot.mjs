// The copy of a milestone's rule tests that later checks compare the file with. Node makes and compares it, so the check needs no
// `cp` or `cmp` and works in PowerShell as well as a POSIX shell. A copy that is missing or unreadable, or that differs by one byte,
// fails the comparison: the guard fails closed.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { StateError } from './state.mjs';

// A path a shell could rewrite comes as --hex, which no shell touches.
function fileFromArgs({ hex, positionals }) {
  if (hex !== undefined) {
    if (!/^(?:[0-9a-f]{2})+$/i.test(hex)) return null;
    return Buffer.from(hex, 'hex').toString('utf8');
  }
  return positionals.length === 1 && positionals[0] ? positionals[0] : null;
}

const snapshotName = (file) => `somi-rules-${String(file).replace(/[^A-Za-z0-9._-]/g, '_')}`;

// git names the place, because .git is a file in a linked worktree or a submodule, where a fixed .git/ path fails.
function snapshotPath(cwd, file) {
  const out = execFileSync('git', ['-c', 'core.fsmonitor=false', 'rev-parse', '--git-path', snapshotName(file)], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  return path.resolve(cwd, out);
}

function keepSnapshot(cwd, file) {
  const to = snapshotPath(cwd, file);
  fs.copyFileSync(path.resolve(cwd, file), to);
  return { kept: true, file, snapshot: to };
}

const readOrNull = (file) => { try { return fs.readFileSync(file); } catch { return null; } };

function compareSnapshot(cwd, file) {
  const to = snapshotPath(cwd, file);
  const copy = readOrNull(to);
  if (!copy) return { same: false, file, reason: 'the snapshot is missing or unreadable' };
  const now = readOrNull(path.resolve(cwd, file));
  if (!now) return { same: false, file, reason: 'the rule file is missing or unreadable' };
  return copy.equals(now) ? { same: true, file } : { same: false, file, reason: 'the rule file differs from its snapshot' };
}

// What `somi rules` prints and its exit code. Anything that keeps the comparison from proving the file unchanged exits 1: a missing copy,
// an unreadable file, no repository. A malformed call is refused.
export function rulesSnapshot(cwd, { keep, same, hex, positionals }) {
  const file = fileFromArgs({ hex, positionals });
  if (Boolean(keep) === Boolean(same) || file === null) throw new StateError('rules takes --keep or --same, and one file, after -- or as --hex');
  try {
    if (keep) return { value: keepSnapshot(cwd, file), ok: true };
    const value = compareSnapshot(cwd, file);
    return { value, ok: value.same };
  } catch (e) {
    return { value: { [keep ? 'kept' : 'same']: false, file, reason: String(e.message ?? e).split('\n')[0] }, ok: false };
  }
}

// The copy of a milestone's rule tests that later checks compare the file with. Node makes and compares it, so the check needs no
// `cp` or `cmp` and works in PowerShell as well as a POSIX shell. A copy that is missing or unreadable, or that differs by one byte,
// fails the comparison: the guard fails closed.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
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

const readOrNull = (file) => { try { return fs.readFileSync(file); } catch { return null; } };
// A rule file is read only as a regular file. A link would let the audit count one text while the diff showed another, its target's
// name, so a link, a folder or a missing file reads as nothing, and every check on it fails closed.
const readRegular = (file) => { try { return fs.lstatSync(file).isFile() ? fs.readFileSync(file) : null; } catch { return null; } };

// The copy holds the bytes read, so what is kept is what was read, never what a link points at.
function keepSnapshot(cwd, file) {
  const bytes = readRegular(path.resolve(cwd, file));
  if (!bytes) return { kept: false, file, reason: 'the rule file is missing or not a regular file' };
  const to = snapshotPath(cwd, file);
  fs.writeFileSync(to, bytes);
  return { kept: true, file, snapshot: to };
}

function compareSnapshot(cwd, file) {
  const to = snapshotPath(cwd, file);
  const copy = readOrNull(to);
  if (!copy) return { same: false, file, reason: 'the snapshot is missing or unreadable' };
  const now = readRegular(path.resolve(cwd, file));
  if (!now) return { same: false, file, reason: 'the rule file is missing, unreadable or not a regular file' };
  return copy.equals(now) ? { same: true, file } : { same: false, file, reason: 'the rule file differs from its snapshot' };
}

// What a rule file holds, counted in its text in any of the languages SoMi reads: its test cases, its assertions, and the marks that
// turn a test off. A skip or todo modifier counts on a test or its context (test.skip, t.skip(), this.skip()), and a skip or todo key
// counts unless its value is plainly off (0, false, null, undefined), so a page's skip of 0 or a list's skip(2) is not taken for one. A todo the data
// spells as text still counts: refusing a stricter change costs a run, and missing a turned-off test costs a rule. Counting text, not a parse, means a count can be off by a comment; the audit only asks that none of them move the
// wrong way, and a fresh reviewer reads the change after it.
const COUNTS = {
  tests: /\b(?:it|test)(?:\.each\([^)]*\))?\s*\(|^[ \t]*(?:async[ \t]+)?def\s+test_\w*\s*\(|\[(?:Fact|Theory|Test|TestMethod|TestCase)\b/gm,
  assertions: /\bexpect(?:\.\w+)?\s*\(|\bassert(?:\.\w+)*\s*[.(]|^[ \t]*assert\s|\bAssert\.\w+\s*\(|\bpytest\.raises\s*\(|\bshould\b/gm,
  skips: /\b(?:it|test|describe|suite|context|t|this|ctx)\.(?:skip|skipIf|only|todo|fixme)\b|['"]?\b(?:skip|todo)['"]?\s*:\s*(?![\s,}]|0\b|false\b|null\b|undefined\b)|\b(?:xit|xdescribe|xtest|fit|fdescribe)\s*\(|@pytest\.mark\.(?:skip|xfail)|@unittest\.(?:skip|expectedFailure)|\bSkip\s*=|\[Ignore\b|\bpytest\.skip\s*\(|\.skipTest\s*\(/gm,
};
const countsOf = (text) => Object.fromEntries(Object.entries(COUNTS).map(([k, re]) => [k, (text.match(re) ?? []).length]));
const MAX_DIFF = 20000;

// The diff of the very bytes the audit counted, written to two files of its own, so git never reads a path a stage could have changed
// under it, and no local diff driver or text conversion changes what the reviewer reads.
function diffOf(before, after) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'somi-rules-'));
  try {
    fs.writeFileSync(path.join(dir, 'frozen'), before);
    fs.writeFileSync(path.join(dir, 'changed'), after);
    execFileSync('git', ['-c', 'core.fsmonitor=false', 'diff', '--no-index', '--no-color', '--no-ext-diff', '--no-textconv', '--text', '--', 'frozen', 'changed'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return '';
  } catch (e) { if (e.status === 1) return String(e.stdout); throw e; } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// The fixed half of reconciling a changed rule file: it refuses a change that leaves fewer test cases or assertions, or more marks that
// turn a test off, or that is too large to print whole, and prints the change for the reviewer who judges the rest. The counts, the diff
// and the copy --keep makes all come from one read of a regular file.
function auditSnapshot(cwd, file) {
  const to = snapshotPath(cwd, file);
  const copy = readOrNull(to);
  const now = readRegular(path.resolve(cwd, file));
  // A link or other non-file in the rule file's place is a change, and refused. A missing copy or file is no verdict on the change:
  // on a live run the audit ran from the wrong folder.
  if (copy && !now && fs.existsSync(path.resolve(cwd, file))) return { kept: false, file, reason: 'the rule file is not a regular file' };
  if (!copy || !now) return { kept: false, unaudited: true, file, reason: copy ? 'the rule file is missing or unreadable' : 'the snapshot is missing or unreadable' };
  const before = countsOf(copy.toString('utf8'));
  const after = countsOf(now.toString('utf8'));
  const weaker = [['tests', 'fewer test cases'], ['assertions', 'fewer assertions']].filter(([k]) => after[k] < before[k]).map(([, why]) => why);
  if (after.skips > before.skips) weaker.push('more tests turned off');
  // git shows a file holding a NUL byte as binary, with no changed line to judge, so such a file is refused outright.
  if (now.includes(0)) weaker.push('a NUL byte, which hides the change from the diff');
  const diff = diffOf(copy, now);
  // A reviewer judges only what it reads, so a change too large to show whole is refused, not shown in part.
  if (diff.length > MAX_DIFF) weaker.push(`a change of more than ${MAX_DIFF} characters, too large to show whole`);
  return { kept: weaker.length === 0, file, before, after, ...(weaker.length ? { reason: `the change leaves ${weaker.join(', ')}` } : {}), diff: diff.slice(0, MAX_DIFF) };
}

// What `somi rules` prints and its exit code. Anything that keeps the comparison from proving the file unchanged exits 1: a missing
// copy, an unreadable file, no repository. --audit exits 1 only on a change that weakens the file, and 2 when it could not judge one,
// so a caller can try the audit again. A malformed call is refused.
const ACTIONS = { keep: keepSnapshot, same: compareSnapshot, audit: auditSnapshot };
const okOf = { keep: (v) => v.kept, same: (v) => v.same, audit: (v) => v.kept };
const failedKey = { keep: 'kept', same: 'same', audit: 'kept' };

export function rulesSnapshot(cwd, { keep, same, audit, hex, positionals }) {
  const file = fileFromArgs({ hex, positionals });
  const chosen = Object.entries({ keep, same, audit }).filter(([, on]) => on).map(([name]) => name);
  if (chosen.length !== 1 || file === null) throw new StateError('rules takes one of --keep, --same or --audit, and one file, after -- or as --hex');
  const [action] = chosen;
  try {
    const value = ACTIONS[action](cwd, file);
    return { value, ok: okOf[action](value), code: value.unaudited ? 2 : undefined };
  } catch (e) {
    return { value: { [failedKey[action]]: false, file, reason: String(e.message ?? e).split('\n')[0] }, ok: false, code: action === 'audit' ? 2 : undefined };
  }
}

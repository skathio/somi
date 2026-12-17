// quality/history.mjs: the checks that read the project's git history, `hotspot` and `co-change` from the 2026-12 research.
// A hotspot is a file over the file complexity limit that changes more often than most (Tornhill, "Code as a Crime Scene"): a change
// that adds complexity to one is told so, and the repo report lists them. A co-change is a file that has almost always changed in the
// same commit as a file the change touches, while the change leaves it alone (Zimmermann et al. 2004, commits of more than 30 files
// left out). How hot a file must be, and how often two files must change together, are limits under quality.history. Both read a window
// of at most the last 1,000 commits before the change, merges counted, so their cost does not grow with the project's age. The window is
// read back from the commit the history is read from, and a shallow clone is enough when no commit in it is a shallow boundary: a walk
// that ends at a real root is a whole window. A window that reaches a boundary, a partial clone, no history, or a history git cannot read
// cannot say how often a file changes, so then each says in the warnings that it was skipped, with a reason, and fails nothing. A
// benchmark draw has no history of its own, so there neither runs.

import { commitOf, eachCommitFiles, isPartial, namesParent, shallowCommits } from '../git-tree.mjs';
import { scoreCoChanges } from './co-change.mjs';
import { report } from './findings.mjs';
import { DEFAULT_LIMITS } from './limits.mjs';

const HISTORY_COMMITS = 1000;
const MIN_REVISIONS = 2;
const MAX_COMMIT_FILES = 30;

const UNKNOWN = 'so how often a file changes is not known';

// Why a window that reaches a shallow boundary after `read` commits was skipped, and how far to deepen it. The boundary's own diff is not
// known, since its parent is missing, so the whole window and the parent of its oldest commit must be there. On a history of many merges
// one deepen may not reach that far, so the count is a floor.
const cutShort = (read) => `the clone is shallow inside the ${HISTORY_COMMITS}-commit history window, after ${read} commits, ${UNKNOWN}; deepen it by at least ${HISTORY_COMMITS + 1 - read} commits with \`git fetch --deepen=${HISTORY_COMMITS + 1 - read}\``;

// The window from `commit`: its files by commit, or `read`, the commits before the first shallow boundary, when it reaches one.
function walkWindow(root, commit) {
  const boundaries = shallowCommits(root);
  const window = { revisions: new Map(), commits: [], read: 0, cut: false };
  eachCommitFiles(root, commit, HISTORY_COMMITS, (files, id) => {
    // git lists a root fetched to exactly as shallow too, though it has no parent to miss.
    window.cut ||= boundaries.has(id) && namesParent(root, id);
    if (window.cut) return;
    window.read += 1;
    for (const file of files) window.revisions.set(file, (window.revisions.get(file) ?? 0) + 1);
    if (files.length > 0 && files.length <= MAX_COMMIT_FILES) window.commits.push(new Set(files));
  });
  return window;
}

/** { revisions: Map(file → commits that changed it), commits: [Set of files] } from `rev` back, or { skipped: why, reason }. */
export function readHistory(root, rev) {
  const commit = commitOf(root, rev);
  if (!commit) return { skipped: 'there is no commit history before the change', reason: 'no-history' };
  // A partial clone's older trees are on its remote, and reading them would fetch, so the check is skipped rather than the gate stopping.
  if (isPartial(root)) return { skipped: `the clone is partial, ${UNKNOWN}`, reason: 'partial' };
  let window;
  // A commit or tree git cannot read is a window that is not whole, never a complete one.
  try { window = walkWindow(root, commit); } catch {
    return { skipped: `history in the window is missing or unreadable, ${UNKNOWN}; \`git fetch --refetch\` restores it`, reason: 'unreadable' };
  }
  if (window.cut) return { skipped: cutShort(window.read), reason: 'shallow' };
  return { revisions: window.revisions, commits: window.commits };
}

/** The warning that says a check did not run, why, and the reason from the fixed set: shallow, partial, no-history, unreadable, coverage-report. */
export const skippedWarning = (check, why, reason) => ({ rule: 'check-skipped', file: '.', line: 1, name: check, reason, message: `${check} was skipped: ${why}` });

/**
 * The fewest revisions a file needs to be among the most changed: the count of the file at the edge of the files above `percentile`,
 * and never less than MIN_REVISIONS, so in a young history a file changed once is not hot. At 100 or more no file is.
 */
function hotThreshold(revisions, percentile) {
  const counts = [...revisions.values()].sort((a, b) => b - a);
  const top = Math.min(counts.length, Math.ceil((counts.length * (100 - percentile)) / 100));
  if (top < 1) return Infinity;
  return Math.max(MIN_REVISIONS, counts[top - 1]);
}

/**
 * Each file whose cognitive total is over `limit` and whose revisions reach `percentile` of the project's files: [{ file, revisions,
 * cognitive }], most changed first.
 */
export function hotspotsOf(history, totals, limit, percentile = DEFAULT_LIMITS.history.hot_percentile) {
  const threshold = hotThreshold(history.revisions, percentile);
  return totals
    .map(({ file, cognitive }) => ({ file, revisions: history.revisions.get(file) ?? 0, cognitive }))
    .filter((f) => f.cognitive > limit && f.revisions >= threshold)
    .sort((a, b) => b.revisions - a.revisions || b.cognitive - a.cognitive);
}

// A change that adds complexity to a file that is a hotspot after it.
function scoreHotspots(ctx, history) {
  const limit = ctx.limits.file.cognitive;
  const percentile = ctx.limits.history.hot_percentile;
  const grown = ctx.totals.filter((t) => t.now.cognitive > t.was.cognitive).map((t) => ({ file: t.file, cognitive: t.now.cognitive }));
  for (const h of hotspotsOf(history, grown, limit, percentile)) {
    report(ctx, { rule: 'hotspot', file: h.file, line: 1, value: h.revisions, limit: hotThreshold(history.revisions, percentile), cognitive: h.cognitive, message: `changed in ${h.revisions} of the last ${HISTORY_COMMITS} commits and ${h.cognitive} complex, over ${limit}, and this change adds to it` });
  }
}

/** The history checks on a change: hotspot and co-change, or a warning for each that it was skipped. */
export function scoreHistory(ctx, changed) {
  if (ctx.mode === 'benchmark' || changed.size === 0) return;
  const history = readHistory(ctx.root, ctx.from);
  if (history.skipped) {
    ctx.warnings.push(skippedWarning('hotspot', history.skipped, history.reason), skippedWarning('co-change', history.skipped, history.reason));
    return;
  }
  scoreHotspots(ctx, history);
  scoreCoChanges(ctx, history, changed);
}

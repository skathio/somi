// quality/compare.mjs: the two trees a change-scoped gate compares. By default the work is the working tree, against where the branch
// left the shared history or, for a commit, the last commit. A pull request may name its own revisions instead, as a hosted review's
// detached checkout must: it often has no default branch, and the guess there compared the head with itself and found nothing.

import { execFileSync } from 'node:child_process';
import { StateError } from '../state.mjs';
import { commitBase, resolveRef, snapshotTree, treeOf, workBase } from '../git-tree.mjs';

const quiet = (root, args) => { try { return execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };
const commitOf = (root, ref) => quiet(root, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`]);
const DEFAULT_FROM = { pr: workBase, commit: commitBase, repo: () => undefined };

/** What head adds to the merge base of base and head: { from, base, head } as commit ids, or { error } naming what the checkout lacks.
 * A missing revision or merge base is never guessed, since a guess can compare a commit with itself and find nothing to fail. */
export function prRange(root, base, head) {
  const [b, h] = [commitOf(root, base), commitOf(root, head)];
  const lacking = [['base', base, b], ['head', head, h]].find(([, , sha]) => !sha);
  if (lacking) return { error: `the ${lacking[0]} revision ${JSON.stringify(lacking[1])} is not a commit in this checkout: fetch it, with the history that leads to it` };
  const from = quiet(root, ['merge-base', b, h]);
  return from ? { from, base: b, head: h } : { error: 'the base and head revisions share no history in this checkout, so the change between them is unknown: fetch the full history, as with fetch-depth: 0' };
}

/** { from, to, revisions } for one scope: --from, or a pull request's --base and --head, or the scope's default. A malformed call, or
 * a revision the checkout cannot resolve, throws a StateError that says why. */
export function comparison(root, { scope, from, base, head }) {
  if (base === undefined && head === undefined) return { from: from !== undefined && scope !== 'repo' ? resolveRef(root, from) : DEFAULT_FROM[scope](root), to: snapshotTree(root) };
  if (scope !== 'pr' || base === undefined || from !== undefined) throw new StateError('--base and --head score a pull request: give --base, and --head unless the working tree is the head, with --scope pr and without --from');
  const range = prRange(root, base, head ?? 'HEAD');
  if (range.error) throw new StateError(range.error);
  return { from: range.from, to: head === undefined ? snapshotTree(root) : treeOf(root, range.head), revisions: { base: range.base, head: range.head } };
}

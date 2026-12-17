// quality/renames.mjs: a file the change moved, as git's rename detection pairs them, is scored as the old file changed, so only the
// lines it changed on the way are added. Read as a deletion and an addition, one `git mv` reported every function, name and copy in the
// file as new. The old path stays a deletion, so what imported it is still checked, and the moved file carries `from`, the path its old
// version is read at.

import { blobRanges, renamedFiles } from '../git-tree.mjs';

/** Rewrites each moved file of `changed`, the gate's map of changed files, in place, as a change to its old version. */
export function pairRenames(root, { from, to }, changed) {
  for (const [old, now] of renamedFiles(root, from, to)) {
    const moved = changed.get(old)?.status.startsWith('D') && changed.get(now)?.status.startsWith('A');
    if (moved) changed.set(now, { status: 'M', from: old, ...blobRanges(root, `${from}:${old}`, `${to}:${now}`) });
  }
}

// quality/co-change.mjs: `co-change` from the 2026-12 research (Zimmermann, Weisgerber, Diehl and Zeller 2004). A file that has almost
// always changed in the same commit as a file the change touches, while the change leaves it alone, is named: support of at least
// quality.history.co_change_support commits together and confidence of at least co_change_confidence_percent, at strict the paper's 3
// and 0.9 for warning about a missing change. history.mjs reads the commits.

import { report } from './findings.mjs';

/**
 * For one changed file, each other file that changed with it in at least `support` commits and `confidence` percent of its commits:
 * [{ other, support, commits }].
 */
function partnersOf(history, file, { co_change_support: least, co_change_confidence_percent: confidence }) {
  const withFile = history.commits.filter((c) => c.has(file));
  const support = new Map();
  for (const commit of withFile) for (const other of commit) if (other !== file) support.set(other, (support.get(other) ?? 0) + 1);
  return [...support].filter(([, n]) => n >= least && n * 100 >= confidence * withFile.length).map(([other, n]) => ({ other, support: n, commits: withFile.length }));
}

// The change is one transaction: a partner it touched too is not missing, and one that no longer exists cannot be.
export function scoreCoChanges(ctx, history, changed) {
  const present = ctx.repoFiles.length > 0 ? new Set(ctx.repoFiles) : null;
  for (const [file, change] of changed) {
    if (change.status.startsWith('D')) continue;
    for (const p of partnersOf(history, file, ctx.limits.history).filter((x) => !changed.has(x.other) && (!present || present.has(x.other)))) {
      report(ctx, { rule: 'co-change', file, line: 1, name: p.other, other: p.other, value: p.support, limit: p.commits, message: `${p.other} changed with it in ${p.support} of its ${p.commits} commits, and this change leaves it alone` });
    }
  }
}

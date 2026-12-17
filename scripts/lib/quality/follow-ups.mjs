// quality/follow-ups.mjs: the 2026-12 research's follow-up rules that read one file the change touched, on what it added: a base class
// naming its subclasses (derived-names.mjs), exports added at once (export-growth.mjs), numbered siblings (sibling-names.mjs), queries
// that write (query-writes.mjs), sleeps in tests (sleeps.mjs) and errors thrown with nothing to say (bare-errors.mjs). Their records are
// in benchmarks/quality/records/follow-ups-2026-12.md, and findings.mjs decides which of them fail.

import { scoreBareErrors } from './bare-errors.mjs';
import { scoreDerivedNames } from './derived-names.mjs';
import { scoreExportGrowth } from './export-growth.mjs';
import { scoreQueryWrites } from './query-writes.mjs';
import { scoreSiblingNames } from './sibling-names.mjs';
import { scoreSleeps } from './sleeps.mjs';

/** Every rule above on one file: { file, tree, added, language, test }. */
export async function scoreFollowUps(ctx, args) {
  scoreDerivedNames(ctx, args);
  await scoreExportGrowth(ctx, args);
  scoreQueryWrites(ctx, args);
  scoreSleeps(ctx, args);
  scoreSiblingNames(ctx, args);
  scoreBareErrors(ctx, args);
}

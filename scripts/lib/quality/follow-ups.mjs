// quality/follow-ups.mjs: the 2026-12 research's follow-up rules that read one file the change touched, on what it added: a base class
// naming its subclasses (derived-names.mjs), exports added at once (export-growth.mjs), negated conditions (negatives.mjs), environment
// reads (env-reads.mjs), short names with long scopes (short-names.mjs) and numbered siblings (sibling-names.mjs), queries that write
// (query-writes.mjs), sleeps in tests (sleeps.mjs), errors thrown with nothing to say (bare-errors.mjs), null returned beside a
// collection (null-collections.mjs) and one-use helpers (indirection.mjs). Their records are in
// benchmarks/quality/records/follow-ups-2026-12.md, and findings.mjs decides which of them fail.

import { scoreBareErrors } from './bare-errors.mjs';
import { scoreDerivedNames } from './derived-names.mjs';
import { scoreEnvReads } from './env-reads.mjs';
import { scoreExportGrowth } from './export-growth.mjs';
import { scoreIndirection } from './indirection.mjs';
import { scoreNegatives } from './negatives.mjs';
import { scoreNullCollections } from './null-collections.mjs';
import { scoreQueryWrites } from './query-writes.mjs';
import { scoreShortNames } from './short-names.mjs';
import { scoreSiblingNames } from './sibling-names.mjs';
import { scoreSleeps } from './sleeps.mjs';

/** Every rule above on one file: { file, tree, added, language, test }. */
export async function scoreFollowUps(ctx, args) {
  scoreDerivedNames(ctx, args);
  await scoreExportGrowth(ctx, args);
  scoreNegatives(ctx, args);
  scoreEnvReads(ctx, args);
  scoreShortNames(ctx, args);
  scoreQueryWrites(ctx, args);
  scoreSleeps(ctx, args);
  scoreSiblingNames(ctx, args);
  scoreBareErrors(ctx, args);
  scoreNullCollections(ctx, args);
  scoreIndirection(ctx, args);
}

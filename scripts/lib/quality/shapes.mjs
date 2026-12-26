// quality/shapes.mjs: the checks on how a change reshapes classes and modules, which compare a product file with its version before the
// change and with the rest of the repository: overrides (overrides.mjs) and what a module exports and imports (module-surface.mjs,
// contracts.mjs, and C#'s in cs-forbidden.mjs). recordShapes reads each touched file once, and
// scoreShapes judges what it kept once the repository's files are read.

import { typeIndex } from './type-index.mjs';
import { scorePythonContracts } from './contracts.mjs';
import { scoreCsForbidden } from './cs-forbidden.mjs';
import { scoreSurface, surfaceOf } from './module-surface.mjs';
import { recordOverrides, scoreOverrides } from './overrides.mjs';
import { languageOf } from './parse.mjs';

export { surfaceOf } from './module-surface.mjs';

/** The languages these checks read. C++ is not one: its headers and overrides are not followed. */
export const SHAPE_LANGUAGES = new Set(['javascript', 'typescript', 'tsx', 'python', 'c-sharp']);

/** What recordShapes keeps for scoreShapes, empty. */
export const newShapes = () => ({ overrides: [], pyRemoved: [], csUsings: [] });

/** One code file the change touched: { file, language, tree, added, before, test }, before surfaceOf its old version or null. */
export function recordShapes(ctx, { file, language, tree, added, before, test }) {
  if (test || !SHAPE_LANGUAGES.has(language)) return;
  const now = surfaceOf(tree, language);
  scoreSurface(ctx, { file, language, now, before });
  recordOverrides(ctx, { file, language, types: now.types, added });
}

/** Every check recordShapes kept a part of, against texts, the repository's files after the change. familyOf names a language's family. */
export async function scoreShapes(ctx, texts, familyOf) {
  scoreCsForbidden(ctx, texts);
  await scorePythonContracts(ctx, texts);
  const family = (file) => familyOf(languageOf(file));
  await scoreOverrides(ctx, typeIndex(texts, family), family);
}

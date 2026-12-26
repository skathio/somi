// quality/unreadable.mjs: which of a change's lines the parser could not follow, for gate.mjs.

import { overlaps } from './findings.mjs';

const MAX_PLACES = 10;

/**
 * Why a change's lines cannot be measured, and the line to report that on, or null when the parser followed them all. C++ is the one
 * language whose file is scored all the same, around those lines: a macro the parser cannot see through is ordinary there, and one of
 * them must not hide the rest of the change.
 */
export function unreadableIn(parsed, added) {
  if (parsed.unanalyzed) return { reason: parsed.unanalyzed, line: 1 };
  const lost = parsed.errors.filter(([a, b]) => overlaps(added, a, b));
  if (lost.length === 0) return null;
  if (parsed.language !== 'cpp') return { reason: 'the parser could not follow the changed lines', line: 1 };
  const places = [...new Set(lost.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)))];
  const more = places.length > MAX_PLACES ? `, and ${places.length - MAX_PLACES} more` : '';
  return { reason: `the parser could not follow these lines: ${places.slice(0, MAX_PLACES).join(', ')}${more}`, line: lost[0][0], partial: true };
}

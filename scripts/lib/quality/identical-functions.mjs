// quality/identical-functions.mjs: identical-functions (Sonar S4144), product code: a function whose body is the same as an earlier
// one's in the same file, three lines or more, reported at the later one. Overloads, which share a name, are left out. A copy of 100
// tokens or more is also a clone.

import { inAdded } from './findings.mjs';
import { descendants, endOf, field, flag, lineOf } from './nodes.mjs';

const BODIED = new Set(['function_declaration', 'generator_function_declaration', 'method_definition', 'function_expression', 'function', 'arrow_function',
  'function_definition', 'method_declaration', 'constructor_declaration', 'local_function_statement']);
const MIN_LINES = 3;

// A body's statements, trimmed line by line so indentation does not count, when they span three lines or more.
function bodyKey(fn) {
  const body = field(fn, 'body');
  const inside = body?.type === 'statement_block' || body?.type === 'block' ? body.namedChildren : [];
  if (inside.length === 0 || endOf(inside.at(-1)) - lineOf(inside[0]) + 1 < MIN_LINES) return null;
  return inside.map((c) => c.text).join('\n').split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
}

/** identical-functions on one product file the change touched: { file, tree, added }. */
export function scoreIdenticalFunctions(ctx, { file, tree, added }) {
  const seen = new Map();
  for (const fn of descendants(tree.rootNode, BODIED)) {
    const key = bodyKey(fn);
    if (!key) continue;
    const name = field(fn, 'name')?.text ?? null;
    if (!seen.has(key)) seen.set(key, []);
    const earlier = seen.get(key).find((e) => e.name === null || e.name !== name);
    if (earlier && (inAdded(added, lineOf(fn)) || inAdded(added, lineOf(earlier.fn)))) flag(ctx, file, fn, 'identical-functions');
    seen.get(key).push({ fn, name });
  }
}

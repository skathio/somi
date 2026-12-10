// quality/unused-imports.mjs: unused-import (Sonar S1128), JavaScript and TypeScript product code, for unused.mjs: an imported name the
// module never mentions again. A name used in JSX, in a type, as a shorthand property or exported again is mentioned. React is left out,
// for the classic JSX runtime. Its count is unused.mjs's loose one: every name of the same text counts as a use.

import { inAdded } from './findings.mjs';
import { descendants, field, flag, lineOf } from './nodes.mjs';

const NAMES = new Set(['identifier', 'type_identifier', 'shorthand_property_identifier']);
const IMPORTS = new Set(['import_statement']);
/** How often each text occurs among the nodes of `types` under root, the nodes at the `skip` start indices left out. */
export const counted = (root, types, skip = new Set()) => {
  const counts = new Map();
  for (const n of descendants(root, types)) if (!skip.has(n.startIndex)) counts.set(n.text, (counts.get(n.text) ?? 0) + 1);
  return counts;
};

// The names an import binds: a default, a namespace, or each specifier by its alias if it has one.
function importedNames(statement) {
  const clause = statement.namedChildren.find((c) => c.type === 'import_clause');
  if (!clause) return [];
  return clause.namedChildren.flatMap((c) => {
    if (c.type === 'identifier') return [c];
    if (c.type === 'namespace_import') return c.namedChildren.filter((x) => x.type === 'identifier');
    if (c.type === 'named_imports') return c.namedChildren.filter((s) => s.type === 'import_specifier').map((s) => field(s, 'alias') ?? field(s, 'name'));
    return [];
  });
}

/** unused-import on one JavaScript or TypeScript product file the change touched: { file, tree, added }. */
export function scoreImports(ctx, { file, tree, added }) {
  const imports = descendants(tree.rootNode, IMPORTS);
  const inImports = new Set(imports.flatMap((s) => descendants(s, NAMES)).map((n) => n.startIndex));
  const uses = counted(tree.rootNode, NAMES, inImports);
  for (const name of imports.flatMap(importedNames)) {
    if (name.text !== 'React' && !uses.has(name.text) && inAdded(added, lineOf(name))) flag(ctx, file, name, 'unused-import');
  }
}

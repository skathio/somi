// quality/derived-names.mjs: base-names-derived (Clean Code G7: base classes should not depend on their derivatives), in JavaScript,
// TypeScript, Python and C# product code. A class whose own body names one of the classes of the same file that extend it, by a new,
// an instanceof or isinstance, or a static call, on a line the change added. A base that knows its subclasses has to change with each
// new one. A class named in another file is not looked for.

import { baseNames } from './class-model.mjs';
import { inAdded, report } from './findings.mjs';
import { descendants, field, lineOf } from './nodes.mjs';

const CLASSES = new Set(['class_declaration', 'abstract_class_declaration', 'class', 'class_definition', 'struct_declaration', 'record_declaration']);
const NAMES = new Set(['identifier', 'type_identifier']);

/** base-names-derived on one file the change touched: { file, tree, added, test }. */
export function scoreDerivedNames(ctx, { file, tree, added, test }) {
  if (test) return;
  const classes = descendants(tree.rootNode, CLASSES).filter((c) => field(c, 'name') && field(c, 'body'));
  for (const base of classes) {
    const name = field(base, 'name').text;
    const derived = new Set(classes.filter((c) => baseNames(c).includes(name)).map((c) => field(c, 'name').text));
    const hit = derived.size > 0 ? descendants(field(base, 'body'), NAMES).find((n) => derived.has(n.text) && inAdded(added, lineOf(n))) : null;
    if (hit) report(ctx, { rule: 'base-names-derived', file, line: lineOf(hit), name, value: 1, limit: 0, other: hit.text });
  }
}

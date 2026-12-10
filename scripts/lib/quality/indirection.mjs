// quality/indirection.mjs: single-use-indirection (Clean Code CH12-5: minimal classes and methods), in product code, beside
// pass-through. A function the change added that nothing outside its file can call, whose name the file mentions once more and only
// once, and whose body is one or two statements: a step small enough to read in place, given a name and a jump for one caller. Not
// callable from outside is a JavaScript or TypeScript function with no export, a Python name with a leading underscore or left out of
// the file's __all__, and a C# method that is not public. A C# method that overrides, or may be overridden, is left out.

import { inAdded } from './findings.mjs';
import { descendants, field, flag, lineOf, statements } from './nodes.mjs';
import { exportsOf } from './python-exports.mjs';

const MAX_STATEMENTS = 2;
const NAMES = new Set(['identifier', 'property_identifier']);
const CS_OPEN = new Set(['public', 'override', 'virtual', 'abstract', 'partial']);

const csHidden = (fn) => !fn.namedChildren.some((c) => c.type === 'modifier' && CS_OPEN.has(c.text));
// Python's own: a leading underscore that is not a dunder's, or a top-level function the module does not offer, which with an __all__
// is one it leaves out.
function pythonHidden(tree) {
  const offered = new Set(exportsOf(tree).map((x) => x.name));
  return (fn) => {
    const name = field(fn, 'name')?.text ?? '';
    return /^_(?!_.*__$)/.test(name) || (fn.parent?.type === 'module' && !offered.has(name));
  };
}
const HIDDEN = {
  python: { types: new Set(['function_definition']), hidden: pythonHidden },
  'c-sharp': { types: new Set(['method_declaration', 'local_function_statement']), hidden: () => csHidden },
};
const SCRIPT = { types: new Set(['function_declaration', 'generator_function_declaration']), hidden: () => (fn) => fn.parent?.type !== 'export_statement' };

const size = (body) => (body?.type === 'arrow_expression_clause' ? 1 : statements(body).length);

/** single-use-indirection on one product file the change touched: { file, tree, added, language, test }. */
export function scoreIndirection(ctx, { file, tree, added, language, test }) {
  if (test) return;
  const { types, hidden } = HIDDEN[language] ?? SCRIPT;
  const isHidden = hidden(tree);
  const mentions = new Map();
  for (const n of descendants(tree.rootNode, NAMES)) mentions.set(n.text, (mentions.get(n.text) ?? 0) + 1);
  for (const fn of descendants(tree.rootNode, types)) {
    const name = field(fn, 'name');
    const small = size(field(fn, 'body')) > 0 && size(field(fn, 'body')) <= MAX_STATEMENTS;
    const usedOnce = Boolean(name) && mentions.get(name.text) === 2;
    if (small && usedOnce && isHidden(fn) && inAdded(added, lineOf(fn))) flag(ctx, file, name, 'single-use-indirection');
  }
}

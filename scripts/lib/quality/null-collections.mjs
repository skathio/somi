// quality/null-collections.mjs: null-collection (Clean Code CH7-7: don't return null), the narrow form, in JavaScript, TypeScript,
// Python and C#. A function the change added that returns a collection it builds on one path, an array, list, dict or set written out
// or a new C# collection, and null, None, undefined or nothing on another, so every caller must check for both. The general form, any
// returned null, is not looked for: types that admit null make it common, and checked.

import { inAdded } from './findings.mjs';
import { SCOPES, descendants, field, flag, lineOf } from './nodes.mjs';

const BODIED = new Set(['function_declaration', 'generator_function_declaration', 'method_definition', 'function_expression', 'function', 'arrow_function',
  'function_definition', 'method_declaration', 'local_function_statement']);
const LITERALS = new Set(['array', 'list', 'dictionary', 'set', 'list_comprehension', 'dictionary_comprehension', 'set_comprehension',
  'array_creation_expression', 'implicit_array_creation_expression', 'collection_expression']);
// A C# collection is told by its type's name before any type arguments, so a long list of arguments is read once.
const COLLECTION_NAME = /(List|Dictionary|Set|Collection|Queue|Stack|Map)$/;
const isCollectionType = (type) => COLLECTION_NAME.test(type.includes('<') ? type.slice(0, type.indexOf('<')) : type);
const NOTHING = new Set(['null', 'None', 'undefined']);

const isCollection = (v) => LITERALS.has(v?.type) || (v?.type === 'object_creation_expression' && isCollectionType(field(v, 'type')?.text ?? ''));
const isNothing = (v) => !v || NOTHING.has(v.text);

/** null-collection on one file the change touched: { file, tree, added }. */
export function scoreNullCollections(ctx, { file, tree, added }) {
  for (const fn of descendants(tree.rootNode, BODIED)) {
    const body = field(fn, 'body');
    if (!body || !inAdded(added, lineOf(fn))) continue;
    const values = descendants(body, new Set(['return_statement']), SCOPES).map((r) => r.namedChildren.find((c) => c.type !== 'comment'));
    if (values.some(isCollection) && values.some(isNothing)) flag(ctx, file, fn, 'null-collection');
  }
}

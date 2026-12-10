// quality/state-writes.mjs: the writes module-state.mjs reports in JavaScript, TypeScript and C#: an assignment, or a ++ or --, in a
// function to a name of the module's state, unless a scope between the function and the module declares that name itself. A write is
// reported when the change added it or added the state it writes.

import { inAdded, report } from './findings.mjs';
import { SCOPES, descendants, field, lineOf, statements } from './nodes.mjs';

const WRITES = new Set(['assignment_expression', 'augmented_assignment_expression', 'update_expression', 'prefix_unary_expression', 'postfix_unary_expression']);
const DECLARATIONS = new Set(['lexical_declaration', 'variable_declaration', 'local_declaration_statement']);
const BLOCKS = new Set(['statement_block', 'block']);

export const declaredNames = (node) => descendants(node, new Set(['variable_declarator'])).map((d) => (field(d, 'name') ?? d.namedChildren.find((c) => c.type === 'identifier'))?.text);

// The name a write assigns: the left side of an assignment, or the operand of ++ and --. C#'s Type.name counts as name.
function written(node) {
  const target = field(node, 'left') ?? field(node, 'argument') ?? field(node, 'operand') ?? node.namedChildren[0];
  if (!target) return null;
  if (target.type === 'identifier') return target.text;
  return target.type === 'member_access_expression' ? field(target, 'name')?.text ?? null : null;
}

// Whether a scope between the write and the module declares the name itself: a function's parameters, or a block's own declarations.
function shadowed(node, name) {
  for (let n = node.parent; n; n = n.parent) {
    const params = SCOPES.has(n.type) ? field(n, 'parameters') ?? field(n, 'parameter') : null;
    if (params && descendants(params, new Set(['identifier'])).some((i) => i.text === name)) return true;
    if (BLOCKS.has(n.type) && statements(n).filter((s) => DECLARATIONS.has(s.type)).some((s) => declaredNames(s).includes(name))) return true;
  }
  return false;
}

const insideFunction = (node) => { for (let n = node.parent; n; n = n.parent) if (SCOPES.has(n.type)) return n; return null; };

/** module-state for each write in a function to one of `state`'s names, a Map of name to the line that declares it. */
export function scoreWrites(ctx, { file, tree, added, language, state }) {
  const seen = new Set();
  for (const w of descendants(tree.rootNode, WRITES)) {
    const name = written(w);
    const fn = state.has(name) ? insideFunction(w) : null;
    if (!fn || !(inAdded(added, lineOf(w)) || inAdded(added, state.get(name))) || shadowed(w, name)) continue;
    const key = `${name}:${fn.startIndex}`;
    if (!seen.has(key)) report(ctx, { rule: 'module-state', file, line: lineOf(w), name, value: 1, limit: 0 }, language);
    seen.add(key);
  }
}

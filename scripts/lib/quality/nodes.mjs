// quality/nodes.mjs: small readers of a tree-sitter tree that the rules in a change's added code share: a node's field and line, the
// nodes of some types under a node, what a call calls, the tokens of some nodes, and the statements of a block.

import { cppName } from './cpp.mjs';
import { report } from './findings.mjs';

export const field = (node, name) => node.childForFieldName(name);
export const lineOf = (node) => node.startPosition.row + 1;
export const endOf = (node) => node.endPosition.row + 1;

// Every function-like node of the grammars, the boundary a rule about one function's own code stops at.
export const SCOPES = new Set(['function_declaration', 'function_expression', 'function', 'arrow_function', 'method_definition', 'generator_function_declaration',
  'generator_function', 'function_definition', 'lambda', 'method_declaration', 'constructor_declaration', 'local_function_statement', 'lambda_expression',
  'anonymous_method_expression', 'accessor_declaration']);

/** Every node of one of `types` under `node` that is its own function's, not one of a function nested in it. */
export const own = (node, types) => descendants(node, new Set(types), SCOPES);

const NONE = new Set();
/** Every node of one of `types` under `node`, itself included. A node below it whose type is in `stop` is left out with all it holds. */
export function descendants(node, types, stop = NONE) {
  const out = [];
  const visit = (n) => {
    if (types.has(n.type)) out.push(n);
    for (const c of n.namedChildren) if (!stop.has(c.type)) visit(c);
  };
  visit(node);
  return out;
}

/** The text of what a call calls, its spaces left out: assert.equal, self.assertTrue, Assert.IsTrue. */
export const calleeOf = (call) => field(call, 'function')?.text.replace(/\s+/g, '') ?? '';

/** The tokens of some nodes, comments left out, joined by spaces: two bodies that read the same have the same tokens. */
export function tokens(nodes) {
  const out = [];
  const visit = (n) => { if (n.type === 'comment') return; if (n.childCount === 0) out.push(n.text); else for (const c of n.children) visit(c); };
  for (const n of nodes) visit(n);
  return out.join(' ');
}

/** The named children of a block that are not comments. */
export const statements = (block) => (block ? block.namedChildren.filter((c) => c.type !== 'comment') : []);

// What a finding names: a name the node is, the name it declares, or the name of the variable it is assigned to.
function nameOf(node) {
  if (/identifier$/.test(node.type)) return node.text;
  const assigned = node.parent?.type === 'variable_declarator' ? field(node.parent, 'name') : null;
  return (field(node, 'name') ?? assigned)?.text ?? cppName(node);
}

/** A finding of a presence rule: the thing is there or it is not, so its value is 1 against a limit of 0. */
export function flag(ctx, file, node, rule) {
  const name = nameOf(node);
  report(ctx, { rule, file, line: lineOf(node), ...(name ? { name } : {}), value: 1, limit: 0 });
}

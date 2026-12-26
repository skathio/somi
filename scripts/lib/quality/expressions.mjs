// quality/expressions.mjs: nested-ternary (ESLint no-nested-ternary, Sonar S3358) on the expressions a change added, in JavaScript,
// TypeScript, Python, C# and C++: a conditional expression inside another, with or without parentheses. As SonarJS does, the search for the
// outer one stops at a function, a lambda, an array, an object, a JSX element or a call's arguments, which read as a unit of their own.
// A chain of ternaries, each the else of the one before, is not nested.

import { inAdded } from './findings.mjs';
import { SCOPES, descendants, field, flag, lineOf } from './nodes.mjs';

const TERNARIES = new Set(['ternary_expression', 'conditional_expression']);
const CONTAINERS = new Set(['object', 'array', 'jsx_element', 'jsx_self_closing_element', 'jsx_fragment', 'jsx_expression', 'list', 'dictionary', 'set', 'tuple',
  'list_comprehension', 'dictionary_comprehension', 'set_comprehension', 'generator_expression', 'array_creation_expression', 'implicit_array_creation_expression',
  'anonymous_object_creation_expression', 'initializer_expression', 'initializer_list', 'arguments', 'argument_list']);

// The outer end of a chain `a ? x : b ? y : z`, where each ternary is the alternative of the one before: a chain reads as one
// if/else-if, so its links are not nested in each other (the audit of 2026-12-17).
const ungroup = (node) => (node.parent?.type === 'parenthesized_expression' ? ungroup(node.parent) : node);
function chainHead(node) {
  const outer = ungroup(node);
  const p = outer.parent;
  const alternative = p && TERNARIES.has(p.type) ? field(p, 'alternative') ?? p.namedChildren.at(-1) : null;
  return alternative?.startIndex === outer.startIndex ? chainHead(p) : node;
}

function insideTernary(node) {
  for (let p = chainHead(node).parent; p && !SCOPES.has(p.type) && !CONTAINERS.has(p.type); p = p.parent) if (TERNARIES.has(p.type)) return true;
  return false;
}

/** nested-ternary on one code file the change touched: { file, tree, added }. */
export function scoreExpressions(ctx, { file, tree, added }) {
  for (const node of descendants(tree.rootNode, TERNARIES)) if (inAdded(added, lineOf(node)) && insideTernary(node)) flag(ctx, file, node, 'nested-ternary');
}

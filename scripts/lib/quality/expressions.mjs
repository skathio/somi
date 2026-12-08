// quality/expressions.mjs: two rules on the expressions a change added, in JavaScript, TypeScript, Python and C#.
// - nested-ternary (ESLint no-nested-ternary, Sonar S3358): a conditional expression inside another, with or without parentheses. As
//   SonarJS does, the search for the outer one stops at a function, a lambda, an array, an object or a JSX element, which read as a
//   unit of their own.
// - magic-number, in its narrow form (Sonar S109), in magic-numbers.mjs.

import { inAdded } from './findings.mjs';
import { scoreMagicNumbers } from './magic-numbers.mjs';
import { SCOPES, descendants, flag, lineOf } from './nodes.mjs';

const TERNARIES = new Set(['ternary_expression', 'conditional_expression']);
const CONTAINERS = new Set(['object', 'array', 'jsx_element', 'jsx_self_closing_element', 'jsx_fragment', 'jsx_expression', 'list', 'dictionary', 'set', 'tuple',
  'list_comprehension', 'dictionary_comprehension', 'set_comprehension', 'generator_expression', 'array_creation_expression', 'implicit_array_creation_expression',
  'anonymous_object_creation_expression', 'initializer_expression']);

function insideTernary(node) {
  for (let p = node.parent; p && !SCOPES.has(p.type) && !CONTAINERS.has(p.type); p = p.parent) if (TERNARIES.has(p.type)) return true;
  return false;
}

function scoreNestedTernaries(ctx, { file, tree, added }) {
  for (const node of descendants(tree.rootNode, TERNARIES)) if (inAdded(added, lineOf(node)) && insideTernary(node)) flag(ctx, file, node, 'nested-ternary');
}

/** Both rules on one code file the change touched: { file, tree, added }. */
export function scoreExpressions(ctx, args) {
  scoreNestedTernaries(ctx, args);
  scoreMagicNumbers(ctx, args);
}

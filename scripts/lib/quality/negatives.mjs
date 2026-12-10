// quality/negatives.mjs: double-negative (Clean Code G29: avoid negative conditionals; ESLint no-negated-condition, Ruff SIM208), in
// JavaScript, TypeScript, Python and C#. Two forms the change added: a ! or not applied to a name that is itself negative, such as
// !disabled or not not_ready; and an if whose condition is a negation and that has an else, which reads better turned round. A guard
// clause, a negated if with no else, is the clear way to leave early, so it is left out, and so is an else that is another if.

import { inAdded } from './findings.mjs';
import { descendants, field, flag, lineOf } from './nodes.mjs';

const NEGATIONS = new Set(['unary_expression', 'prefix_unary_expression', 'not_operator']);
const NEGATIVE_WORD = /^(not|no|non|disabled?)$|^un[a-z]{3,}$/;
const ELSE_IF = new Set(['if_statement', 'elif_clause']);

const isNegation = (n) => NEGATIONS.has(n?.type) && (n.type === 'not_operator' || n.child(0)?.type === '!');
const unwrap = (n) => (n?.type === 'parenthesized_expression' ? unwrap(n.namedChildren[0]) : n);
// The words of a name's last part: notReady and not_ready are both not and ready.
const wordsOf = (text) => (text.split('.').at(-1) ?? '').replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split('_').filter(Boolean);
const negativeName = (n) => /^[\w.]+$/.test(n?.text ?? '') && wordsOf(n.text).some((w) => NEGATIVE_WORD.test(w));

// The else of an if, or null when it has none or its else is another if: C# holds the else's statement itself as the alternative,
// JavaScript an else_clause, and Python every elif and the else.
function elseOf(n) {
  const alternatives = n.childrenForFieldName('alternative');
  const last = alternatives.length === 1 ? alternatives[0] : null;
  const inner = last?.type === 'else_clause' ? field(last, 'body') ?? last.namedChildren.find((c) => c.type !== 'comment') : last;
  return ELSE_IF.has(inner?.type) ? null : inner;
}

/** double-negative on one file the change touched: { file, tree, added }. */
export function scoreNegatives(ctx, { file, tree, added }) {
  for (const n of descendants(tree.rootNode, NEGATIONS)) {
    const operand = field(n, 'argument') ?? field(n, 'operand') ?? n.namedChildren[0];
    if (isNegation(n) && negativeName(operand) && inAdded(added, lineOf(n))) flag(ctx, file, n, 'double-negative');
  }
  for (const n of descendants(tree.rootNode, new Set(['if_statement']))) {
    if (isNegation(unwrap(field(n, 'condition'))) && elseOf(n) && inAdded(added, lineOf(n))) flag(ctx, file, n, 'double-negative');
  }
}

// quality/flow.mjs: two rules on the code inside functions the change added to.
// - unreachable-code (ESLint no-unreachable, Sonar S1763, Pylint W0101), JavaScript, TypeScript and Python: a statement after a
//   return, throw or raise, break or continue in the same block, a switch case's statements included. A function declaration and a var
//   with no value are hoisted, so they are not dead; neither is a yield after a return, Python's way to write an empty generator.
// - identical-functions (Sonar S4144), product code, in identical-functions.mjs.

import { overlaps, inAdded } from './findings.mjs';
import { scoreIdenticalFunctions } from './identical-functions.mjs';
import { descendants, endOf, field, flag, lineOf } from './nodes.mjs';

const BLOCKS = new Set(['statement_block', 'block', 'switch_case', 'switch_default']);
const JUMPS = new Set(['return_statement', 'throw_statement', 'raise_statement', 'break_statement', 'continue_statement']);
const HOISTED = new Set(['comment', 'function_declaration', 'generator_function_declaration']);

function reachable(statement) {
  if (HOISTED.has(statement.type)) return true;
  if (statement.type === 'variable_declaration') return statement.namedChildren.every((d) => d.type !== 'variable_declarator' || !field(d, 'value'));
  return statement.type === 'expression_statement' && statement.namedChildren[0]?.type === 'yield';
}

function scoreUnreachable(ctx, { file, tree, added }) {
  for (const block of descendants(tree.rootNode, BLOCKS)) {
    const value = field(block, 'value');
    const inside = block.namedChildren.filter((c) => c.type !== 'comment' && !(value && c.startIndex === value.startIndex));
    const jump = inside.findIndex((c) => JUMPS.has(c.type));
    const dead = jump < 0 ? null : inside.slice(jump + 1).find((c) => !reachable(c));
    if (dead && (inAdded(added, lineOf(inside[jump])) || overlaps(added, lineOf(dead), endOf(dead)))) flag(ctx, file, dead, 'unreachable-code');
  }
}

/** The flow rules on one file the change touched. Unreachable code is not looked for in C#, for which no rule was read. */
export function scoreFlow(ctx, { file, tree, added, language, test }) {
  if (language !== 'c-sharp') scoreUnreachable(ctx, { file, tree, added });
  if (!test) scoreIdenticalFunctions(ctx, { file, tree, added });
}

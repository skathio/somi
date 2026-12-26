// quality/flow.mjs: two rules on the code inside functions the change added to.
// - unreachable-code (ESLint no-unreachable, Sonar S1763, Pylint W0101), JavaScript, TypeScript, Python and C++: a statement
//   after a return, throw or raise, break or continue in the same block, a switch case's statements included. A function declaration and
//   a var with no value are hoisted, so they are not dead; neither is a yield after a return, Python's way to write an empty generator, nor
//   a co_return or co_yield, which makes a C++ function a coroutine. A C++ goto ends a block too, and a label in one starts it again.
// - identical-functions (Sonar S4144), product code, in identical-functions.mjs.

import { overlaps, inAdded } from './findings.mjs';
import { scoreIdenticalFunctions } from './identical-functions.mjs';
import { descendants, endOf, field, flag, lineOf } from './nodes.mjs';

const BLOCKS = new Set(['statement_block', 'block', 'switch_case', 'switch_default', 'compound_statement', 'case_statement']);
const JUMPS = new Set(['return_statement', 'throw_statement', 'raise_statement', 'break_statement', 'continue_statement', 'goto_statement', 'co_return_statement']);
const HOISTED = new Set(['comment', 'function_declaration', 'generator_function_declaration']);
const COROUTINE = new Set(['co_return_statement', 'co_yield_statement']);
const LABELS = new Set(['labeled_statement', 'case_statement']);

function reachable(statement) {
  if (HOISTED.has(statement.type) || COROUTINE.has(statement.type)) return true;
  if (statement.type === 'variable_declaration') return statement.namedChildren.every((d) => d.type !== 'variable_declarator' || !field(d, 'value'));
  return statement.type === 'expression_statement' && statement.namedChildren[0]?.type === 'yield';
}

// What a jump may leave dead in a C++ block: the statements up to the next label, a goto's or a case's, since control can come in there.
// A preprocessor line ends them too, since it may choose the jump's other half, and so does code the parser could not follow. Such code
// just before the jump may be its condition, as in `if MACRO (a) return;`.
const doubtful = (c) => c.hasError || c.type.startsWith('preproc_') || descendants(c, LABELS).length > 0;
function cppStatements(inside, jump) {
  if (inside[jump - 1]?.hasError) return [];
  const end = inside.findIndex((c, i) => i >= jump && doubtful(c));
  return end < 0 ? inside : inside.slice(0, end);
}

function scoreUnreachable(ctx, { file, tree, added, language }) {
  for (const block of descendants(tree.rootNode, BLOCKS)) {
    const value = field(block, 'value');
    const inside = block.namedChildren.filter((c) => c.type !== 'comment' && !(value && c.startIndex === value.startIndex));
    const jump = inside.findIndex((c) => JUMPS.has(c.type));
    const read = language === 'cpp' && jump >= 0 ? cppStatements(inside, jump) : inside;
    const dead = jump < 0 ? null : read.slice(jump + 1).find((c) => !reachable(c));
    if (dead && (inAdded(added, lineOf(inside[jump])) || overlaps(added, lineOf(dead), endOf(dead)))) flag(ctx, file, dead, 'unreachable-code');
  }
}

/** The flow rules on one file the change touched. Unreachable code is not looked for in C#, for which no rule was read. */
export function scoreFlow(ctx, { file, tree, added, language, test }) {
  if (language !== 'c-sharp') scoreUnreachable(ctx, { file, tree, added, language });
  if (!test) scoreIdenticalFunctions(ctx, { file, tree, added });
}

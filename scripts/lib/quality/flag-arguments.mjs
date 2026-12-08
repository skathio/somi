// quality/flag-arguments.mjs: flag-argument (Clean Code F3, "Flag Arguments"): a boolean parameter whose only use is to
// choose between two branches of the function, so the function does two things and the caller picks one with a bare true or false.
// A boolean parameter is one annotated boolean or bool, or one whose default is false. It is a flag when every use of it in the body
// is the condition of an if or of a conditional expression, negated or not; a use in any other way, such as being returned or passed
// on, means it carries data. JavaScript, TypeScript and Python. Reported on the function's line when the change added the parameter.
// Advice, by its calibration (findings.mjs).

import { inAdded, report } from './findings.mjs';
import { descendants, field, lineOf } from './nodes.mjs';

const FUNCTIONS = new Set(['function_declaration', 'function_expression', 'arrow_function', 'method_definition', 'generator_function_declaration', 'function_definition']);
const LANGUAGES = new Set(['javascript', 'typescript', 'tsx', 'python']);
const BOOLEAN = /^:?\s*(boolean|bool)$/;
const FALSE = /^(false|False)$/;
const USES = new Set(['identifier', 'shorthand_property_identifier']);
const CHOOSERS = new Set(['if_statement', 'elif_clause', 'ternary_expression', 'conditional_expression']);
const WRAPPERS = new Set(['parenthesized_expression', 'unary_expression', 'not_operator']);

// A parameter's name when it is a boolean, else null.
function booleanName(param) {
  const name = field(param, 'pattern') ?? field(param, 'left') ?? field(param, 'name') ?? (param.type === 'typed_parameter' ? param.namedChildren[0] : null);
  if (name?.type !== 'identifier') return null;
  const type = field(param, 'type')?.text ?? '';
  const value = field(param, 'value') ?? field(param, 'right');
  return BOOLEAN.test(type) || FALSE.test(value?.text ?? '') ? name.text : null;
}

const same = (a, b) => Boolean(a) && Boolean(b) && a.startIndex === b.startIndex && a.endIndex === b.endIndex;
// The condition of an if, an elif, a ternary, or a Python conditional expression (`a if c else b`, whose condition is in the middle).
const conditionOf = (node) => (node.type === 'conditional_expression' ? node.namedChildren[1] : field(node, 'condition'));

// Whether a use of the name only chooses a branch: it is, perhaps negated or in parentheses, the condition of a chooser.
function chooses(use) {
  let n = use;
  while (WRAPPERS.has(n.parent?.type)) n = n.parent;
  return CHOOSERS.has(n.parent?.type) && same(conditionOf(n.parent), n);
}

function isFlag(body, name) {
  const uses = descendants(body, USES).filter((n) => n.text === name);
  return uses.length > 0 && uses.every(chooses);
}

/** flag-argument on one product file the change touched: { file, tree, added, language, test }. */
export function scoreFlagArguments(ctx, { file, tree, added, language, test }) {
  if (test || !LANGUAGES.has(language)) return;
  for (const fn of descendants(tree.rootNode, FUNCTIONS)) {
    const body = field(fn, 'body');
    const params = (field(fn, 'parameters')?.namedChildren ?? []).filter((p) => inAdded(added, lineOf(p)));
    for (const name of params.map(booleanName).filter((n) => n && body && isFlag(body, n))) {
      report(ctx, { rule: 'flag-argument', file, line: lineOf(fn), name: `${field(fn, 'name')?.text ?? '<anonymous>'}(${name})`, value: 1, limit: 0 }, language);
    }
  }
}

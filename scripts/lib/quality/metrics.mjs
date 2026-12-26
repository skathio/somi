// quality/metrics.mjs: per-function structure of JavaScript, TypeScript, C#, Python and C++, from a tree-sitter tree. SoMi-CC v1 follows SonarSource's
// cognitive complexity: +1 for each break in linear flow, plus the nesting level for one that is nested, +1 per sequence of like
// boolean operators, +1 for recursion, and nothing for shorthand such as ?? or ?. . It deviates in one way, written down so nobody
// reads it as Sonar parity: a function nested in another is scored as its own unit, starting at the control-flow nesting around the
// point where it is defined. Sonar folds it into the outer function, which would score a test file's describe block as one function.

import { conditionCount } from './conditions.mjs';
import { cppParameters, cppQualifiers, isBodiless, isVoid } from './cpp.mjs';
import { nameOf } from './unit-names.mjs';

// The C#, Python and C++ grammars' node types sit beside the JavaScript ones. An else-if in C# is an if_statement held directly as the
// alternative. Python holds every elif and the else as alternatives of the one if, catches with except, and branches with match.
const FUNCTIONS = new Set(['function_declaration', 'function_expression', 'function', 'arrow_function', 'method_definition', 'generator_function_declaration', 'generator_function',
  'method_declaration', 'constructor_declaration', 'destructor_declaration', 'operator_declaration', 'conversion_operator_declaration', 'local_function_statement', 'lambda_expression', 'anonymous_method_expression',
  'accessor_declaration', 'function_definition', 'lambda']);
const LOOPS = new Set(['for_statement', 'for_in_statement', 'for_of_statement', 'while_statement', 'do_statement', 'foreach_statement', 'for_range_loop']);
const TERNARY = new Set(['ternary_expression', 'conditional_expression', 'switch_expression']);
const DEPTH = new Set(['if_statement', 'switch_statement', 'match_statement', 'try_statement', ...LOOPS]);
const CATCHES = new Set(['catch_clause', 'except_clause', 'except_group_clause']);
const NOT_A_PARAMETER = new Set(['comment', 'positional_separator', 'keyword_separator']);
// Python and C++ parameters a caller may leave out. Together they do the work of one options object in JavaScript, so they count as one.
const OPTIONAL_PARAMETER = new Set(['default_parameter', 'typed_default_parameter', 'list_splat_pattern', 'dictionary_splat_pattern', 'optional_parameter_declaration']);
// A C# params array, and the ... of a C++ function that takes any number of arguments.
const SPREAD = new Set(['params', '...']);
const BOOLEAN = new Set(['&&', '||']);
// C++ may spell its boolean operators as words.
const WORDS = Object.freeze({ and: '&&', or: '||' });
const JSX = new Set(['jsx_element', 'jsx_self_closing_element', 'jsx_fragment']);

const field = (node, name) => node.childForFieldName(name);
const same = (a, b) => Boolean(a && b) && a.startIndex === b.startIndex && a.endIndex === b.endIndex && a.type === b.type;
const isElseIf = (node) => node.type === 'if_statement' && (node.parent?.type === 'else_clause' || same(node, field(node.parent, 'alternative')));
const written = (node) => field(node, 'operator')?.type ?? node.children.find((c) => !c.isNamed && BOOLEAN.has(c.type))?.type;
const operator = (node) => WORDS[written(node)] ?? written(node);
const parametersOf = (node) => field(node, 'parameters') ?? cppParameters(node);

function paramCount(node) {
  if (field(node, 'parameter')) return 1;
  const params = parametersOf(node);
  if (params?.type === 'implicit_parameter') return 1;
  if (!params) return 0;
  // A Python method's self or cls is how the language passes the object, not an argument a caller gives.
  const receiver = (c, i) => i === 0 && node.type === 'function_definition' && c.type === 'identifier' && (c.text === 'self' || c.text === 'cls');
  // A C# params array is the keyword, its type and its name held directly in the list, and C++'s ... a token of its own: one parameter,
  // counted once after the rest.
  const spread = params.children.findIndex((c) => SPREAD.has(c.type));
  const listed = spread < 0 ? params.namedChildren : params.children.slice(0, spread).filter((c) => c.isNamed);
  const given = listed.filter((c, i) => !NOT_A_PARAMETER.has(c.type) && !isVoid(c) && !receiver(c, i));
  const required = given.filter((c) => !OPTIONAL_PARAMETER.has(c.type)).length;
  return required + (required < given.length ? 1 : 0) + (spread < 0 ? 0 : 1);
}

// Names a function takes through destructured parameters: `function f({ a, b, c })` takes three, though it has one parameter. A
// large options object hides as many inputs as a long parameter list.
const PATTERNS = new Set(['object_pattern', 'array_pattern']);
function optionCount(node) {
  const params = field(node, 'parameters');
  if (!params) return 0;
  const patternOf = (p) => (PATTERNS.has(p.type) ? p : [field(p, 'pattern'), field(p, 'left')].find((x) => x && PATTERNS.has(x.type)));
  return params.namedChildren.map(patternOf).filter(Boolean).reduce((n, p) => n + p.namedChildren.filter((c) => c.type !== 'comment').length, 0);
}

// A Python docstring is documentation held in a string statement, so it is not a line of code.
const isDocstring = (n) => n.type === 'expression_statement' && n.parent?.type === 'block' && n.namedChildCount === 1 && n.namedChildren[0].type === 'string';

// Lines that hold code: the start row of every token that is not a comment. A nested function's lines are its own, as its complexity
// is, so a test file's describe block is not as long as every test inside it.
function logicalLines(node, { nested = false } = {}) {
  const rows = new Set();
  const visit = (n) => {
    if ((!nested && n !== node && FUNCTIONS.has(n.type)) || isDocstring(n)) return;
    if (n.childCount === 0) { if (n.type !== 'comment' && n.text.trim() !== '') rows.add(n.startPosition.row); return; }
    for (const c of n.children) visit(c);
  };
  visit(node);
  return rows.size;
}

function hasJsx(node) {
  if (JSX.has(node.type)) return true;
  return node.namedChildren.some((c) => !FUNCTIONS.has(c.type) && hasJsx(c));
}

// What each structure that breaks linear flow adds, and which of its parts sit one nesting level deeper. An else-if adds one and keeps
// the nesting of the if it continues; an else adds one.
function ifStatement(node, nesting, ctx) {
  const elseIf = isElseIf(node);
  ctx.score += elseIf ? 1 : 1 + nesting;
  const base = elseIf ? nesting - 1 : nesting;
  ctx.walk(field(node, 'condition'), base);
  ctx.walk(field(node, 'consequence'), base + 1);
  for (const alternative of node.childrenForFieldName('alternative')) {
    if (alternative.type === 'elif_clause') {
      ctx.score += 1;
      ctx.walk(field(alternative, 'condition'), base);
      ctx.walk(field(alternative, 'consequence'), base + 1);
      continue;
    }
    const inner = alternative.type === 'else_clause' ? alternative.namedChildren.find((c) => c.type !== 'comment') : alternative;
    if (inner && inner.type !== 'if_statement') ctx.score += 1;
    ctx.walk(inner, base + 1);
  }
}

// An except clause has no body field: everything it holds sits one level deeper.
const catches = (node, nesting, ctx) => {
  ctx.score += 1 + nesting;
  for (const c of node.namedChildren) ctx.walk(c, nesting + 1);
};

const nestsIn = (fields) => (node, nesting, ctx) => {
  ctx.score += 1 + nesting;
  const deeper = fields.map((f) => field(node, f));
  for (const c of node.namedChildren) ctx.walk(c, deeper.some((d) => same(c, d)) ? nesting + 1 : nesting);
};

const STRUCTURES = {
  if_statement: ifStatement,
  ternary_expression: nestsIn(['consequence', 'alternative']),
  conditional_expression: nestsIn(['consequence', 'alternative']),
  switch_expression: (node, nesting, ctx) => {
    ctx.score += 1 + nesting;
    for (const c of node.namedChildren) ctx.walk(c, c.type === 'switch_expression_arm' ? nesting + 1 : nesting);
  },
  switch_statement: nestsIn(['body']),
  match_statement: nestsIn(['body']),
  catch_clause: nestsIn(['body']),
  except_clause: catches,
  except_group_clause: catches,
  ...Object.fromEntries([...LOOPS].map((type) => [type, nestsIn(['body'])])),
};

// Increments that do not nest: a jump to a label, a new sequence of like boolean operators, and a call of the function itself.
const labelled = (node) => (field(node, 'label') || node.namedChildren.some((c) => c.type === 'statement_identifier') ? 1 : 0);
const sequence = (node) => {
  const op = operator(node);
  return BOOLEAN.has(op) && !(node.parent?.type === 'binary_expression' && operator(node.parent) === op) ? 1 : 0;
};
const recursion = (node, ctx) => {
  const callee = field(node, 'function');
  return ctx.name && callee?.type === 'identifier' && callee.text === ctx.name ? 1 : 0;
};
// Python spells its boolean operators as words and keeps them in a node type of their own.
const wordSequence = (node) => (node.parent?.type === 'boolean_operator' && operator(node.parent) === operator(node) ? 0 : 1);
const FLAT = { break_statement: labelled, continue_statement: labelled, goto_statement: () => 1, binary_expression: sequence, boolean_operator: wordSequence, call_expression: recursion, invocation_expression: recursion, call: recursion };

// Cognitive complexity of one unit. Nested functions are left out here and scored as their own units by unitsOf.
function cognitive(unit, name, startNesting) {
  // A C++ method is named with its class and calls itself without it.
  const ctx = { score: 0, name: name?.split('::').at(-1) };
  ctx.walk = (node, nesting) => {
    if (!node || (node !== unit && FUNCTIONS.has(node.type))) return;
    const structure = STRUCTURES[node.type];
    if (structure) { structure(node, nesting, ctx); return; }
    ctx.score += FLAT[node.type]?.(node, ctx) ?? 0;
    for (const c of node.namedChildren) ctx.walk(c, nesting);
  };
  const body = field(unit, 'body');
  for (const c of body ? [body] : unit.namedChildren) ctx.walk(c, startNesting);
  return ctx.score;
}

function maxDepth(unit) {
  let max = 0;
  const walk = (node, depth) => {
    if (node !== unit && FUNCTIONS.has(node.type)) return;
    const counts = DEPTH.has(node.type) && !isElseIf(node);
    const d = counts ? depth + 1 : depth;
    if (d > max) max = d;
    for (const c of node.namedChildren) walk(c, d);
  };
  walk(unit, 0);
  return max;
}

// What condition-complexity's count needs from the grammars: where a unit ends, and a binary expression's operator.
const CONDITION_GRAMMAR = Object.freeze({ isFunction: (n) => FUNCTIONS.has(n.type), operator });

// The control-flow nesting around a node, counted up to the unit that holds it.
function nestingAt(node) {
  let n = 0;
  for (let p = node.parent, child = node; p && !FUNCTIONS.has(p.type); child = p, p = p.parent) {
    if (LOOPS.has(p.type) || p.type === 'switch_statement' || p.type === 'match_statement' || CATCHES.has(p.type) || TERNARY.has(p.type)) n += 1;
    if (p.type === 'if_statement' && !same(child, field(p, 'condition'))) n += 1;
  }
  return n;
}

// A React component is a function with a capital name that holds JSX.
const kindOf = (node, name, file) => (/\.(jsx|tsx)$/.test(file) && /^[A-Z]/.test(name ?? '') && hasJsx(node) ? 'component' : 'function');

/** Every function in the tree with its metrics: name, kind, lines, cognitive, depth, params, options and conditions, oldest-first by position. */
export function unitsOf(tree, { file = '', isTest = false } = {}) {
  const units = [];
  const visit = (node, inherited) => {
    if (FUNCTIONS.has(node.type) && !isBodiless(node)) {
      const start = inherited + nestingAt(node);
      const name = nameOf(node);
      units.push({
        name: name ?? `<anonymous:${node.startPosition.row + 1}>`,
        kind: isTest ? 'test' : kindOf(node, name, file),
        start: node.startPosition.row + 1,
        end: node.endPosition.row + 1,
        lines: logicalLines(node),
        cognitive: cognitive(node, name, start),
        depth: maxDepth(node),
        // A pytest test names the fixtures it wants as parameters. Nobody passes them, so they are not arguments to count.
        params: isTest && node.type === 'function_definition' ? 0 : paramCount(node),
        options: optionCount(node),
        conditions: conditionCount(node, CONDITION_GRAMMAR),
        // C# and C++ overloads, and a constructor beside its destructor, share a name: the gate tells them apart by this.
        signature: `${node.type}(${(parametersOf(node) ?? field(node, 'parameter'))?.text.replace(/\s+/g, ' ') ?? ''})${cppQualifiers(node)}`,
      });
      for (const c of node.namedChildren) visit(c, start);
      return;
    }
    for (const c of node.namedChildren) visit(c, inherited);
  };
  visit(tree.rootNode, 0);
  return units;
}

/** Lines that hold code in the whole file, functions included. */
export const codeLines = (tree) => logicalLines(tree.rootNode, { nested: true });
/** The lines of code in one node, the functions inside it included, as codeLines counts a whole file. */
export const nodeLines = (node) => logicalLines(node, { nested: true });

/** Complexity of code outside any function, which counts toward the file's total. */
export function topLevelCognitive(tree) {
  return cognitive(tree.rootNode, null, 0);
}

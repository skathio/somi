// The kinds of unit a gate check is counted in that are read from a file's nodes alone: functions, comments, handlers, branches
// and literals. check-units.mjs says which check is counted in which.
import { SCOPES, calleeOf, descendants, endOf, field, lineOf, own } from '../../scripts/lib/quality/nodes.mjs';

const span = (node) => [lineOf(node), endOf(node)];
const of = (...types) => { const set = new Set(types); return (tree) => descendants(tree.rootNode, set); };
const inside = (node, types) => { for (let p = node.parent; p; p = p.parent) if (types.has(p.type)) return true; return false; };

const functions = (tree) => descendants(tree.rootNode, SCOPES);
const nameOf = (fn) => field(fn, 'name')?.text ?? (fn.parent?.type === 'variable_declarator' ? field(fn.parent, 'name')?.text : null) ?? null;
const comments = of('comment');
const CATCHES = new Set(['catch_clause', 'except_clause', 'except_group_clause']);
const catches = (tree) => descendants(tree.rootNode, CATCHES);
const throws = of('throw_statement', 'raise_statement', 'throw_expression');
const jumps = of('return_statement', 'throw_statement', 'raise_statement', 'break_statement', 'continue_statement');
const calls = of('call_expression', 'call', 'invocation_expression');
const QUERY = /^([gG]et|[iI]s|[hH]as|[fF]ind)[A-Z_]/;
const DEFAULTS = new Set(['default_parameter', 'typed_default_parameter']);
const ASSERTION = /^(assert\b|expect\(|self\.assert|pytest\.raises|Assert\.)|\.Should\(/;
const TEST_ATTRIBUTE = /\b(Fact|Theory|Test|TestMethod|TestCase)\b/;

// Runs of comments on adjoining lines, each run one block.
function commentBlocks(tree) {
  const blocks = [];
  for (const [start, end] of comments(tree).map(span)) {
    const last = blocks.at(-1);
    if (last && start <= last[1] + 1) last[1] = end; else blocks.push([start, end]);
  }
  return blocks;
}

// An if that opens a chain with an else, a switch or match, or a conditional expression.
const isChain = (node) => node.type !== 'if_statement' || (Boolean(field(node, 'alternative')) && !['else_clause', 'if_statement'].includes(node.parent?.type));
const namesItsError = (clause) => Boolean(field(clause.namedChildren.find((c) => c.type === 'catch_declaration') ?? clause, 'name') ?? field(clause, 'parameter'));

// The blocks that hold a jump statement directly.
const jumpBlocks = (tree) => [...new Map(jumps(tree).filter((j) => j.parent).map((j) => [j.parent.id, j.parent])).values()];

/** The kinds of unit read from a file's nodes alone: (tree) to its nodes or its [first line, last line] ranges. */
export const NODE_KINDS = Object.freeze({
  function: functions,
  'named function': (tree) => functions(tree).filter(nameOf),
  'function of 3 lines or more': (tree) => functions(tree).filter((fn) => endOf(fn) - lineOf(fn) >= 2),
  'function with a default parameter': (tree) => functions(tree).filter((fn) => field(fn, 'parameters') && descendants(field(fn, 'parameters'), DEFAULTS, SCOPES).length > 0),
  'function with a comment above it': (tree) => { const ends = new Set(comments(tree).map(endOf)); return functions(tree).filter((fn) => ends.has(lineOf(fn) - 1)).map((fn) => [lineOf(fn) - 1, endOf(fn)]); },
  'function with two or more returns': (tree) => functions(tree).filter((fn) => own(fn, ['return_statement']).length >= 2),
  'query-named function': (tree) => functions(tree).filter((fn) => QUERY.test(nameOf(fn) ?? '')),
  'test function': (tree) => functions(tree).filter((fn) => (fn.type === 'method_declaration' ? fn.namedChildren.some((c) => c.type === 'attribute_list' && TEST_ATTRIBUTE.test(c.text)) : /^test/.test(nameOf(fn) ?? ''))),
  'comment block': commentBlocks,
  'catch clause': catches,
  'catch clause that names its exception': (tree) => catches(tree).filter(namesItsError),
  'throw or raise': throws,
  'throw or raise in a handler': (tree) => throws(tree).filter((n) => inside(n, CATCHES)),
  'block with a jump': jumpBlocks,
  'branch chain': (tree) => of('if_statement', 'switch_statement', 'match_statement', 'switch_expression', 'ternary_expression', 'conditional_expression')(tree).filter(isChain),
  'conditional expression': of('ternary_expression', 'conditional_expression'),
  'if statement': of('if_statement'),
  'number in a function': (tree) => of('number', 'integer', 'float', 'integer_literal', 'real_literal')(tree).filter((n) => inside(n, SCOPES)),
  'assertion': (tree) => [...of('assert_statement')(tree), ...calls(tree).filter((c) => ASSERTION.test(calleeOf(c)) && c.parent?.type !== 'member_expression')],
});

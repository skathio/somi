// quality/trivial-assertions.mjs: trivial-assertion (Sonar S5914 and S5863), for test-rules.mjs, in JavaScript, TypeScript and Python
// tests: an assertion that cannot fail, a literal asserted true or one value compared with itself.

import { inAdded } from './findings.mjs';
import { calleeOf, descendants, field, flag, lineOf } from './nodes.mjs';

const CALLS = new Set(['call_expression', 'call', 'invocation_expression']);
const SIMPLE = new Set(['identifier', 'number', 'string', 'true', 'false', 'null', 'integer', 'float']);
const JS_EQUAL = /^assert(\.strict)?\.(equal|strictEqual|deepEqual|deepStrictEqual)$/;
const JS_TRUE = /^assert(\.strict)?(\.ok)?$/;
const MATCHERS = new Set(['toBe', 'toEqual', 'toStrictEqual']);
const PY_EQUAL = /^self\.(assertEqual|assertEquals|assertIs)$/;

const argsOf = (call) => field(call, 'arguments')?.namedChildren.filter((c) => c.type !== 'comment' && c.type !== 'keyword_argument') ?? [];
const sameValue = (a, b) => Boolean(a && b) && SIMPLE.has(a.type) && a.type === b.type && a.text === b.text;

// expect(a).toBe(b), with a and b the same literal or name.
function trivialExpect(call) {
  const callee = field(call, 'function');
  const subject = callee?.type === 'member_expression' ? field(callee, 'object') : null;
  if (!MATCHERS.has(field(callee, 'property')?.text) || subject?.type !== 'call_expression' || calleeOf(subject) !== 'expect') return false;
  return sameValue(argsOf(subject)[0], argsOf(call)[0]);
}

function trivialCall(call) {
  const callee = calleeOf(call);
  const [first, second] = argsOf(call);
  if (JS_TRUE.test(callee) || callee === 'self.assertTrue') return ['true', 'True'].includes(first?.text) && SIMPLE.has(first.type);
  if (JS_EQUAL.test(callee) || PY_EQUAL.test(callee)) return sameValue(first, second);
  return call.type === 'call_expression' && trivialExpect(call);
}

// assert True, or a literal that is always true: a non-empty string or a number other than zero.
function trivialAssert(statement) {
  const value = statement.namedChildren[0];
  if (value?.type === 'true') return true;
  if (value?.type === 'string') return value.namedChildren.some((c) => c.type === 'string_content');
  return (value?.type === 'integer' || value?.type === 'float') && Number(value.text.replace(/_/g, '')) !== 0;
}

/** trivial-assertion on one JavaScript, TypeScript or Python test file the change touched: { file, tree, added }. */
export function scoreTrivialAssertions(ctx, { file, tree, added }) {
  for (const node of descendants(tree.rootNode, new Set([...CALLS, 'assert_statement']))) {
    if (!inAdded(added, lineOf(node))) continue;
    if (node.type === 'assert_statement' ? trivialAssert(node) : trivialCall(node)) flag(ctx, file, node, 'trivial-assertion');
  }
}

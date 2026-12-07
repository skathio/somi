// quality/python-tests.mjs: two of test-rules.mjs's rules on Python test files. skipped-test (Sonar S1607): a skip decorator with no
// reason, where a string or reason= is the reason and so is a conditional skipif. test-without-assertion (Sonar S2699): a test_
// function that asserts nothing, so it passes whatever the code does. Assertions in a helper it calls are not seen, so it stays advice.

import { inAdded } from './findings.mjs';
import { calleeOf, descendants, field, flag, lineOf } from './nodes.mjs';

const PY_SKIP = /^(pytest\.mark\.skip|unittest\.skip)$/;
// A Python skip decorator with no reason: bare, or called with neither a string nor reason=.
function unreasonedSkip(decorator) {
  const value = decorator.namedChildren[0];
  if (value?.type !== 'call') return PY_SKIP.test(value?.text ?? '');
  const args = field(value, 'arguments')?.namedChildren ?? [];
  return PY_SKIP.test(calleeOf(value)) && !args.some((a) => a.type === 'string' || (a.type === 'keyword_argument' && field(a, 'name')?.text === 'reason'));
}

const ASSERTS = /(^|\.)(assert\w*|raises)$/;
// A test_ function with no assert statement and no call that asserts: pytest.raises, self.assert*, or a mock's assert_*.
function assertsNothing(fn) {
  if (descendants(fn, new Set(['assert_statement'])).length > 0) return false;
  return !descendants(fn, new Set(['call'])).some((c) => ASSERTS.test(calleeOf(c)));
}

/** skipped-test and test-without-assertion on one Python test file the change touched: { file, tree, added }. */
export function scorePythonTests(ctx, { file, tree, added }) {
  for (const decorator of descendants(tree.rootNode, new Set(['decorator']))) if (inAdded(added, lineOf(decorator)) && unreasonedSkip(decorator)) flag(ctx, file, decorator, 'skipped-test');
  for (const fn of descendants(tree.rootNode, new Set(['function_definition']))) {
    if (/^test/.test(field(fn, 'name')?.text ?? '') && inAdded(added, lineOf(fn)) && assertsNothing(fn)) flag(ctx, file, fn, 'test-without-assertion');
  }
}

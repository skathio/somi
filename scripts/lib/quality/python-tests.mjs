// quality/python-tests.mjs: test-rules.mjs's skipped-test (Sonar S1607) on Python test files: a skip decorator with no reason, where a
// string or reason= is the reason and so is a conditional skipif.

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

/** skipped-test on one Python test file the change touched: { file, tree, added }. */
export function scorePythonTests(ctx, { file, tree, added }) {
  for (const decorator of descendants(tree.rootNode, new Set(['decorator']))) if (inAdded(added, lineOf(decorator)) && unreasonedSkip(decorator)) flag(ctx, file, decorator, 'skipped-test');
}

// quality/test-rules.mjs: rules on the tests a change added, beside slop.mjs's JavaScript ones.
// - trivial-assertion (Sonar S5914 and S5863), JavaScript, TypeScript and Python: an assertion that cannot fail, a literal asserted true
//   or one value compared with itself. C#'s Assert.IsTrue(true) is in queries.mjs. C#'s Assert.AreEqual(x, x) is left out: no rule
//   source names it.
// - skipped-test (Sonar S1607), Python and C#: a test skipped with no reason. A reason in a string or reason=, a conditional skipif, an
//   [Ignore("why")], a comment to the right of [Ignore] or a [WorkItem] beside it is the reason.
// - test-without-assertion (Sonar S2699), C# and Python: a test that asserts nothing, so it passes whatever the code does. A C# test is
//   a method with a test attribute; a Python test is a test_ function in a test file. Assertions in a helper it calls are not seen, so
//   it stays advice.
// Each is in its own module: trivial-assertions.mjs, and python-tests.mjs and csharp-tests.mjs for the other two.

import { scoreCsharpTests } from './csharp-tests.mjs';
import { scorePythonTests } from './python-tests.mjs';
import { scoreTrivialAssertions } from './trivial-assertions.mjs';

/** The test rules on one code file the change touched: { file, tree, added, language, test }. Python's apply to test files only. */
export function scoreTestRules(ctx, args) {
  if (args.language === 'c-sharp') scoreCsharpTests(ctx, args);
  if (!args.test) return;
  if (args.language === 'python') scorePythonTests(ctx, args);
  if (args.language !== 'c-sharp') scoreTrivialAssertions(ctx, args);
}

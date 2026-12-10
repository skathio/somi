// quality/csharp-tests.mjs: two of test-rules.mjs's rules in C#. skipped-test (Sonar S1607): an [Ignore] with no reason, where an
// [Ignore("why")], a comment to the right of [Ignore] or a [WorkItem] beside it is the reason. test-without-assertion (Sonar S2699): a
// method with a test attribute that asserts nothing. Assertions in a helper it calls are not seen, so it stays advice.

import { inAdded } from './findings.mjs';
import { calleeOf, descendants, field, flag, lineOf } from './nodes.mjs';

const TEST_ATTRIBUTES = new Set(['Fact', 'Theory', 'Test', 'TestMethod', 'TestCase']);
const CS_ASSERTS = /\bAssert\b|\.Should\b|\bVerify|\bReceived\b|\bThrows/;
const attributeName = (attribute) => field(attribute, 'name')?.text.replace(/^.*\./, '').replace(/Attribute$/, '') ?? '';
const attributesOf = (method) => method.namedChildren.filter((c) => c.type === 'attribute_list').flatMap((l) => l.namedChildren.filter((a) => a.type === 'attribute'));

// [Ignore] with no argument, no [WorkItem] beside it and no comment after it on its line.
function unreasonedIgnore(method, attribute) {
  if (attributeName(attribute) !== 'Ignore' || attribute.namedChildren.some((c) => c.type === 'attribute_argument_list')) return false;
  const next = attribute.parent.nextSibling;
  const commented = next?.type === 'comment' && next.startPosition.row === attribute.parent.endPosition.row;
  return !commented && !attributesOf(method).some((a) => attributeName(a) === 'WorkItem');
}

/** skipped-test and test-without-assertion on one C# file the change touched: { file, tree, added }. */
export function scoreCsharpTests(ctx, { file, tree, added }) {
  for (const method of descendants(tree.rootNode, new Set(['method_declaration']))) {
    const attributes = attributesOf(method);
    for (const a of attributes) if (inAdded(added, lineOf(a)) && unreasonedIgnore(method, a)) flag(ctx, file, a, 'skipped-test');
    const isTest = attributes.some((a) => TEST_ATTRIBUTES.has(attributeName(a)));
    const body = field(method, 'body');
    const asserts = body && descendants(body, new Set(['invocation_expression'])).some((c) => CS_ASSERTS.test(calleeOf(c)));
    if (isTest && body && !asserts && inAdded(added, lineOf(field(method, 'name')))) flag(ctx, file, method, 'test-without-assertion');
  }
}

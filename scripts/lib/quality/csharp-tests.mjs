// quality/csharp-tests.mjs: test-rules.mjs's skipped-test (Sonar S1607) in C#: an [Ignore] with no reason, where an [Ignore("why")], a
// comment to the right of [Ignore] or a [WorkItem] beside it is the reason.

import { inAdded } from './findings.mjs';
import { descendants, field, flag, lineOf } from './nodes.mjs';

const attributeName = (attribute) => field(attribute, 'name')?.text.replace(/^.*\./, '').replace(/Attribute$/, '') ?? '';
const attributesOf = (method) => method.namedChildren.filter((c) => c.type === 'attribute_list').flatMap((l) => l.namedChildren.filter((a) => a.type === 'attribute'));

// [Ignore] with no argument, no [WorkItem] beside it and no comment after it on its line.
function unreasonedIgnore(method, attribute) {
  if (attributeName(attribute) !== 'Ignore' || attribute.namedChildren.some((c) => c.type === 'attribute_argument_list')) return false;
  const next = attribute.parent.nextSibling;
  const commented = next?.type === 'comment' && next.startPosition.row === attribute.parent.endPosition.row;
  return !commented && !attributesOf(method).some((a) => attributeName(a) === 'WorkItem');
}

/** skipped-test on one C# file the change touched: { file, tree, added }. */
export function scoreCsharpTests(ctx, { file, tree, added }) {
  for (const method of descendants(tree.rootNode, new Set(['method_declaration']))) {
    for (const a of attributesOf(method)) if (inAdded(added, lineOf(a)) && unreasonedIgnore(method, a)) flag(ctx, file, a, 'skipped-test');
  }
}

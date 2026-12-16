// quality/disguise.mjs: JavaScript and TypeScript written so the gate's counts do not see it. condition-complexity counts && and ||
// but starts again inside call arguments, so a condition can be passed through a list and a callback instead of written out:
// - disguised-condition: a list literal that is the receiver of .every(Boolean) or .some(Boolean), which is && or || over its items.
// - single-item-chain: a list literal of one item, not a spread, that is the receiver of an array method, which wraps one value only to
//   filter, map or join it.
// Each finding is on what the change added to product code, since a test may list one case on purpose. Python's all([...]) and
// any([...]) are idiomatic, so only the JavaScript family is checked.

import { report, inAdded } from './findings.mjs';

const field = (node, name) => node.childForFieldName(name);
const lineOf = (node) => node.startPosition.row + 1;
const STANDS_FOR = { every: '&&', some: '||' };
const CHAINED = new Set(['filter', 'map', 'flatMap', 'join', 'every', 'some', 'find', 'reduce']);

function arrayCalls(node, out = []) {
  if (node.type === 'call_expression') {
    const callee = field(node, 'function');
    const receiver = callee?.type === 'member_expression' ? field(callee, 'object') : null;
    if (receiver?.type === 'array') out.push({ call: node, receiver, method: field(callee, 'property')?.text });
  }
  for (const c of node.namedChildren) arrayCalls(c, out);
  return out;
}

const items = (node) => (node ? node.namedChildren.filter((c) => c.type !== 'comment') : []);

function ruleOf({ call, receiver, method }) {
  const args = items(field(call, 'arguments'));
  if (STANDS_FOR[method] && args.length === 1 && args[0].type === 'identifier' && args[0].text === 'Boolean') {
    return { rule: 'disguised-condition', operator: STANDS_FOR[method] };
  }
  const listed = items(receiver);
  if (CHAINED.has(method) && listed.length === 1 && listed[0].type !== 'spread_element') return { rule: 'single-item-chain', method };
  return null;
}

/** Each disguised condition and single-item chain whose list starts on an added line of one JavaScript or TypeScript file. */
export function scoreDisguises(ctx, { file, tree, added }) {
  for (const found of arrayCalls(tree.rootNode)) {
    if (!inAdded(added, lineOf(found.receiver))) continue;
    const hit = ruleOf(found);
    if (hit) report(ctx, { file, line: lineOf(found.receiver), value: 1, limit: 0, ...hit });
  }
}

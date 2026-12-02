// quality/type-switch.mjs: the open/closed guardrail's measure. A switch or match on a value's type, or an if/else-if chain that tests
// a type in each branch, grows a branch for every new kind, where the kinds could carry the behaviour themselves. design.mjs holds a
// change to how many such branches a new one may have.

const field = (node, name) => node.childForFieldName(name);
const members = (body) => (body?.namedChildren ?? []).filter((c) => c.type !== 'comment');

// A condition that tests what kind of value it holds: instanceof, typeof, isinstance, or a .type, .kind or __class__ comparison.
const TYPE_TEST = /\binstanceof\b|\btypeof\b|\bisinstance\(|\.(type|kind|__class__)\s*(===?|!==?|==)/;
const TYPE_SUBJECT = /typeof\b|\.(type|kind)\)?$/;
const conditionOf = (node) => field(node, 'condition')?.text ?? '';

// The branches of an if/else-if chain that each test a type, counted from its head while they keep doing so.
function typeChain(node) {
  const elifs = node.namedChildren.filter((c) => c.type === 'elif_clause');
  if (!TYPE_TEST.test(conditionOf(node))) return 0;
  if (elifs.length > 0) {
    let n = 1;
    for (const e of elifs) { if (!TYPE_TEST.test(conditionOf(e))) break; n += 1; }
    return n;
  }
  let n = 0;
  for (let cur = node; cur && TYPE_TEST.test(conditionOf(cur)); n += 1) {
    const alt = field(cur, 'alternative');
    cur = alt?.type === 'else_clause' ? alt.namedChildren.find((c) => c.type === 'if_statement') : null;
  }
  return n;
}

/** How many branches of one node test a value's type: a switch or match on a type, or the head of an if/else-if chain. 0 for any other node. */
export function typeBranches(node) {
  if (node.type === 'switch_statement' && TYPE_SUBJECT.test(field(node, 'value')?.text ?? '')) return members(field(node, 'body')).filter((c) => c.type === 'switch_case').length;
  if (node.type === 'match_statement' && /\.(type|kind)$|^type\(/.test(field(node, 'subject')?.text ?? '')) return members(field(node, 'body')).length;
  // An else-if is the alternative of the if before it, so only the head of a chain is counted.
  if (node.type === 'if_statement' && node.parent?.type !== 'else_clause') return typeChain(node);
  return 0;
}

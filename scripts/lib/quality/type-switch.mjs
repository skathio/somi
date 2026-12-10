// quality/type-switch.mjs: the open/closed guardrail's measure. A switch or match on a value's type, or an if/else-if chain that tests
// a type in each branch, grows a branch for every new kind, where the kinds could carry the behaviour themselves. design.mjs holds a
// change to how many such branches a new one may have.

import { descendants } from './nodes.mjs';

const field = (node, name) => node.childForFieldName(name);
const members = (body) => (body?.namedChildren ?? []).filter((c) => c.type !== 'comment');

// A condition that tests what kind of value it holds: instanceof, typeof, isinstance, or a .type, .kind or __class__ comparison.
const TYPE_TEST = /\binstanceof\b|\btypeof\b|\bisinstance\(|\.(type|kind|__class__)\s*(===?|!==?|==)/;
const TYPE_SUBJECT = /typeof\b|\.(type|kind)\)?$/;
// C# tests a type with a pattern that names one: `is Circle c`, `is Circle`, `is Square { Side: 1 }`, and with GetType() == typeof(T).
// A constant pattern names a type only when it is one capitalised name, so `is Color.Red` and `is null` are values.
const CS_TYPE_PATTERNS = new Set(['declaration_pattern', 'type_pattern', 'recursive_pattern']);
const namesType = (p) => (p.type === 'recursive_pattern' ? Boolean(field(p, 'type')) : CS_TYPE_PATTERNS.has(p.type));
const typePattern = (p) => Boolean(p) && (namesType(p) || (p.type === 'constant_pattern' && /^[A-Z]\w*$/.test(p.text)));
const csTypeTest = (condition) => /\bGetType\(\)/.test(condition.text) || descendants(condition, new Set(['is_pattern_expression'])).some((e) => typePattern(field(e, 'pattern')));
const testsType = (node) => {
  const condition = field(node, 'condition');
  return Boolean(condition) && (TYPE_TEST.test(condition.text) || csTypeTest(condition));
};

// The if that continues a chain: Python's elif is a clause of its own, JavaScript holds it in an else_clause and C# as the alternative.
export function nextInChain(node) {
  const alt = field(node, 'alternative');
  if (alt?.type === 'if_statement') return alt;
  return alt?.type === 'else_clause' ? alt.namedChildren.find((c) => c.type === 'if_statement') : null;
}

// The branches of an if/else-if chain that each test a type, counted from its head while they keep doing so.
function typeChain(node) {
  const elifs = node.namedChildren.filter((c) => c.type === 'elif_clause');
  if (!testsType(node)) return 0;
  if (elifs.length > 0) {
    let n = 1;
    for (const e of elifs) { if (!testsType(e)) break; n += 1; }
    return n;
  }
  let n = 0;
  for (let cur = node; cur && testsType(cur); n += 1) cur = nextInChain(cur);
  return n;
}

const leadsWithType = (node) => typePattern(node.namedChildren.find((c) => c.type !== 'comment' && c.type !== 'case'));
const isElseIf = (node) => node.parent?.type === 'else_clause' || (node.parent?.type === 'if_statement' && field(node.parent, 'alternative')?.startIndex === node.startIndex);

/** How many branches of one node test a value's type: a switch or match on a type, or the head of an if/else-if chain. 0 for any other node. */
export function typeBranches(node) {
  // C#'s switch statement and switch expression on a value's type, an arm for each type.
  if (node.type === 'switch_expression') return node.namedChildren.filter((c) => c.type === 'switch_expression_arm' && leadsWithType(c)).length;
  if (node.type === 'switch_statement' && members(field(node, 'body')).some((c) => c.type === 'switch_section')) return members(field(node, 'body')).filter(leadsWithType).length;
  if (node.type === 'switch_statement' && TYPE_SUBJECT.test(field(node, 'value')?.text ?? '')) return members(field(node, 'body')).filter((c) => c.type === 'switch_case').length;
  if (node.type === 'match_statement' && /\.(type|kind)$|^type\(/.test(field(node, 'subject')?.text ?? '')) return members(field(node, 'body')).length;
  // An else-if is the alternative of the if before it, so only the head of a chain is counted.
  if (node.type === 'if_statement' && !isElseIf(node)) return typeChain(node);
  return 0;
}

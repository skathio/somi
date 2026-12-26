// quality/branch-arms.mjs: the arms of an if/else-if chain, as branches.mjs compares them. Each arm is { at, test, body, last }. The
// chains differ by grammar: JavaScript holds an else-if in an else_clause, C# as the if's own alternative, and Python as elif_clause
// beside an else_clause. C++'s else_clause is as JavaScript's.

import { endOf, field, lineOf, statements } from './nodes.mjs';

const BLOCKS = new Set(['statement_block', 'block', 'compound_statement']);

/** The statements of an arm's body: a block's own, or the one statement that is the body. */
export function bodyOf(node) {
  if (!node) return [];
  return BLOCKS.has(node.type) ? statements(node) : [node];
}
export const same = (a, b) => Boolean(a && b) && a.startIndex === b.startIndex && a.endIndex === b.endIndex;

// An arm's own lines run from where it starts to the end of its body, so an if's arm does not hold the else-ifs after it.
export const arm = (at, test, body) => ({ at, test: test ? test.text.replace(/\s+/g, '') : null, body, last: body.length ? endOf(body.at(-1)) : lineOf(at) });

// An if is a chain's head unless it is the else-if of the if before it.
export function isHead(node) {
  const p = node.parent;
  if (p?.type === 'else_clause' && !field(p, 'body')) return false;
  return !(p?.type === 'if_statement' && same(field(p, 'alternative'), node));
}

// What follows one if: the next if of the chain, or the else's body.
function nextOf(node) {
  const alt = node.namedChildren.find((c) => c.type === 'else_clause') ?? (field(node, 'alternative')?.type === 'elif_clause' ? null : field(node, 'alternative'));
  if (!alt) return {};
  if (alt.type === 'if_statement') return { next: alt };
  if (alt.type !== 'else_clause') return { otherwise: arm(alt, null, bodyOf(alt)) };
  const body = field(alt, 'body');
  const inner = statements(alt);
  if (!body && inner.length === 1 && inner[0].type === 'if_statement') return { next: inner[0] };
  return { otherwise: arm(alt, null, bodyOf(body ?? inner[0])) };
}

/** The arms of the if/else-if chain that starts at `head`, and the else's arm or null: { arms, otherwise }. */
export function ifArms(head) {
  const arms = [];
  let otherwise = null;
  for (let cur = head; cur;) {
    arms.push(arm(cur, field(cur, 'condition'), bodyOf(field(cur, 'consequence'))));
    for (const e of cur.namedChildren.filter((c) => c.type === 'elif_clause')) arms.push(arm(e, field(e, 'condition'), bodyOf(field(e, 'consequence'))));
    const step = nextOf(cur);
    otherwise = step.otherwise ?? null;
    cur = step.next;
  }
  return { arms, otherwise };
}

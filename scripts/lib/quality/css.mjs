// quality/css.mjs: stylesheet rules the gate checks. All of them are convention, not measured outcomes: nesting depth, how many
// compound selectors a selector chains, ID selectors (which win every specificity fight) and !important. Only nesting fails a change;
// the other three are advice (findings.mjs).

const COMBINATORS = new Set(['descendant_selector', 'child_selector', 'sibling_selector', 'adjacent_sibling_selector']);

function compound(selector) {
  let n = 1;
  const visit = (s) => { if (COMBINATORS.has(s.type)) n += 1; for (const c of s.namedChildren) visit(c); };
  visit(selector);
  return n;
}

function count(node, type) {
  let n = node.type === type ? 1 : 0;
  for (const c of node.namedChildren) n += count(c, type);
  return n;
}

// `!important` inside `@media (prefers-reduced-motion: ...)` is the standard reduced-motion reset, which has to beat every animation
// the page sets, so it is not counted there.
const REDUCED_MOTION = /prefers-reduced-motion/i;
const reducedMotion = (node) => node.type === 'media_statement' && node.namedChildren.some((c) => c.type !== 'block' && REDUCED_MOTION.test(c.text));

// One rule set's measures, at its nesting depth; motion is whether it sits in a reduced-motion block.
function measure(node, block, depth, motion) {
  const selectors = node.namedChildren.find((c) => c.type === 'selectors');
  const list = selectors ? selectors.namedChildren : [];
  const own = block ? block.namedChildren.filter((c) => c.type !== 'rule_set') : [];
  return {
    line: node.startPosition.row + 1,
    end: node.endPosition.row + 1,
    nesting: depth + 1,
    compound: Math.max(0, ...list.map(compound)),
    ids: list.reduce((s, sel) => s + count(sel, 'id_selector'), 0),
    important: motion ? 0 : own.reduce((s, d) => s + count(d, 'important'), 0),
  };
}

/** [{ line, nesting, compound, ids, important }] for every rule set, with its first line. */
export function cssRules(tree) {
  const out = [];
  const visit = (node, depth, motion = false) => {
    if (node.type === 'rule_set') {
      const block = node.namedChildren.find((c) => c.type === 'block');
      out.push(measure(node, block, depth, motion));
      if (block) for (const c of block.namedChildren) visit(c, depth + 1, motion);
      return;
    }
    for (const c of node.namedChildren) visit(c, depth, motion || reducedMotion(node));
  };
  visit(tree.rootNode, 0);
  return out;
}

// quality/switch-arms.mjs: the arms of a switch or match, as branches.mjs compares them. Switch arms are switch_case and switch_default
// in JavaScript, switch_section in C#, case_clause in a Python match and case_statement in C++.

import { arm, bodyOf, same } from './branch-arms.mjs';
import { field, statements } from './nodes.mjs';

// A C# section's labels come before its last colon and its statements after it.
function sectionArm(section) {
  const colon = section.children.findLastIndex((c) => !c.isNamed && c.type === ':');
  const labels = section.children.slice(0, colon).filter((c) => c.isNamed && c.type !== 'comment');
  const body = section.children.slice(colon + 1).filter((c) => c.isNamed && c.type !== 'comment');
  return { isDefault: section.children.some((c) => c.type === 'default'), arm: arm(section, labels.length ? { text: labels.map((l) => l.text).join('|') } : null, body) };
}

function caseArm(node) {
  if (node.type === 'switch_section') return sectionArm(node);
  if (node.type === 'case_clause') {
    const patterns = node.namedChildren.filter((c) => c.type === 'case_pattern');
    return { isDefault: patterns.length === 1 && patterns[0].text.trim() === '_', arm: arm(node, { text: patterns.map((p) => p.text).join('|') }, bodyOf(field(node, 'consequence'))) };
  }
  const value = field(node, 'value');
  return { isDefault: node.type === 'switch_default' || (node.type === 'case_statement' && !value), arm: arm(node, value, statements(node).filter((c) => !same(c, value))) };
}

/** The arms of a switch or match, and the default's arm or null: { arms, otherwise }. */
export function switchArms(node) {
  const arms = [];
  let otherwise = null;
  for (const c of statements(field(node, 'body'))) {
    if (!['switch_case', 'switch_default', 'switch_section', 'case_clause', 'case_statement'].includes(c.type)) continue;
    const found = caseArm(c);
    if (found.isDefault) otherwise = found.arm; else arms.push(found.arm);
  }
  return { arms, otherwise };
}

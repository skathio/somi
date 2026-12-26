// quality/unit-names.mjs: what a function is called, for metrics.mjs: its own name, or the name of what it is assigned to.

import { cppName } from './cpp.mjs';
import { field } from './nodes.mjs';

/** The name of a function node in any of the gate's languages, or null for one with none. */
export function nameOf(node) {
  // A C# property's get and set are named for the property, so every property's getter is not the same function called get.
  if (node.type === 'accessor_declaration') return `${field(node.parent?.parent, 'name')?.text ?? '<property>'}.${field(node, 'name')?.text ?? node.children[0]?.text}`;
  const own = field(node, 'name')?.text ?? cppName(node);
  if (own) return own;
  const p = node.parent;
  if (p?.type === 'variable_declarator') return field(p, 'name')?.text ?? null;
  if (p?.type === 'init_declarator' && field(p, 'declarator')?.type === 'identifier') return field(p, 'declarator').text;
  if (p?.type === 'pair') return field(p, 'key')?.text ?? null;
  if (p?.type === 'assignment_expression' || p?.type === 'assignment') return field(p, 'left')?.text ?? null;
  if (p?.type === 'public_field_definition' || p?.type === 'field_definition') return field(p, 'property')?.text ?? field(p, 'name')?.text ?? null;
  return null;
}

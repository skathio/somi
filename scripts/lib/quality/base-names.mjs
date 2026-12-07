// quality/base-names.mjs: the simple names a class or interface node extends or implements, for class-model.mjs and the rules that
// follow a class to its bases.

import { field } from './nodes.mjs';

const BASE_NAMES = new Set(['identifier', 'type_identifier', 'member_expression', 'attribute', 'qualified_name', 'generic_name', 'generic_type', 'nested_type_identifier']);

// The last simple name of a base: Component for React.Component, Model for models.Model, Base for Base<T>.
function simpleName(node) {
  if (node.type === 'generic_name') return node.namedChildren.find((c) => c.type === 'identifier')?.text ?? null;
  const last = field(node, 'property') ?? field(node, 'attribute') ?? field(node, 'name');
  return last && last !== node ? simpleName(last) : node.text;
}

// The expressions a type names as its bases, by grammar: JavaScript's class_heritage holds one, TypeScript's extends and implements
// clauses, an interface's extends_type_clause, Python's superclasses beside keywords such as metaclass=, and C#'s base_list, which mixes
// the base class with interfaces.
function baseNodes(node) {
  const heritage = node.namedChildren.find((c) => c.type === 'class_heritage');
  if (heritage) {
    const clauses = heritage.namedChildren.filter((c) => c.type === 'extends_clause' || c.type === 'implements_clause');
    return clauses.length > 0 ? clauses.flatMap((c) => c.namedChildren) : heritage.namedChildren.slice(0, 1);
  }
  const listed = field(node, 'superclasses') ?? node.namedChildren.find((c) => c.type === 'base_list' || c.type === 'extends_type_clause');
  return listed ? listed.namedChildren : [];
}

/** The simple names a class or interface node extends or implements. */
export const baseNames = (node) => baseNodes(node).filter((n) => BASE_NAMES.has(n.type)).map(simpleName).filter(Boolean);

// quality/class-model.mjs: the classes and interfaces of one parsed file as plain data, for the rules that compare a type with the
// types it extends or implements (overrides.mjs, interfaces.mjs). A type is { name, line, end, kind, bases, members }: kind is
// interface, abstract or class, bases are the simple names it extends or implements, and each member is { name, line, kind, body,
// params, override, optional, abstract }. A body is abstract (none), empty, throws (its one statement throws) or works. type-index.mjs
// finds a type by name in the repository's files.

import { baseNames } from './base-names.mjs';
import { bodyKind, paramsOf } from './member-shapes.mjs';
import { field, lineOf, endOf } from './nodes.mjs';

export { baseNames } from './base-names.mjs';

const TYPES = new Set(['class_declaration', 'abstract_class_declaration', 'class', 'class_definition', 'interface_declaration', 'struct_declaration', 'record_declaration']);
const ABSTRACT_DECORATOR = /^@(abc\.)?abstractmethod\b/m;
// A class's bases are followed this far at most, so a cyclic or malformed hierarchy costs a bounded amount.
export const MAX_BASES = 10;

const modifiers = (node) => new Set(node.namedChildren.filter((c) => c.type === 'modifier').map((c) => c.text));
const has = (node, token) => node.children.some((c) => c.type === token);

function method(node, extra = {}) {
  const mods = modifiers(node);
  const body = field(node, 'body');
  const abstract = node.type === 'abstract_method_signature' || node.type === 'method_signature' || mods.has('abstract') || extra.abstract === true;
  return {
    name: field(node, 'name')?.text ?? '', line: lineOf(node), end: endOf(node), kind: 'method', params: paramsOf(field(node, 'parameters')),
    body: abstract ? 'abstract' : bodyKind(body), override: mods.has('override'), optional: has(node, '?'), abstract, static: mods.has('static') || has(node, 'static'),
  };
}

const property = (node) => ({ name: field(node, 'name')?.text ?? '', line: lineOf(node), end: endOf(node), kind: 'property', optional: has(node, '?'), abstract: true, body: 'abstract' });

// One member of a type's body, or null for what is not a method or a declared property.
function memberOf(node) {
  if (['method_definition', 'method_declaration', 'abstract_method_signature', 'method_signature', 'function_definition'].includes(node.type)) return method(node);
  if (node.type === 'decorated_definition') {
    const def = field(node, 'definition');
    return def?.type === 'function_definition' ? method(def, { abstract: ABSTRACT_DECORATOR.test(node.text) }) : null;
  }
  if (node.type === 'property_signature' || node.type === 'property_declaration') return property(node);
  return null;
}

function kindOf(node, members) {
  if (node.type === 'interface_declaration') return 'interface';
  if (node.type === 'abstract_class_declaration' || modifiers(node).has('abstract')) return 'abstract';
  return node.type === 'class_definition' && members.some((m) => m.abstract) ? 'abstract' : 'class';
}

/** Every class and interface in a tree as plain data. */
export function typesOf(tree) {
  const out = [];
  const visit = (node) => {
    if (TYPES.has(node.type) && field(node, 'name')) {
      const members = (field(node, 'body')?.namedChildren ?? []).map(memberOf).filter(Boolean);
      out.push({ name: field(node, 'name').text, line: lineOf(node), end: endOf(node), kind: kindOf(node, members), bases: baseNames(node), members });
    }
    for (const c of node.namedChildren) visit(c);
  };
  visit(tree.rootNode);
  return out;
}

/** The members an implementer must provide: all of an interface's, the abstract ones of an abstract class. */
export function contractOf(type) {
  if (type.kind === 'interface') return type.members;
  return type.kind === 'abstract' ? type.members.filter((m) => m.abstract) : [];
}

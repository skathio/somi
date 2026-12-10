// quality/private-members.mjs: unused-private-member (Sonar S1068 and S1144, ESLint no-unused-private-class-members), for unused.mjs:
// a member only its class can reach that the class never uses: a JavaScript #member, a TypeScript private one, a Python __method, a C#
// private field or method. A C# partial class and a member with an attribute may be used where the gate cannot see.

import { inAdded } from './findings.mjs';
import { descendants, field, flag, lineOf } from './nodes.mjs';

// Each private member of a class: its name node, and the node types and count of them that mean it is used.
const hasPrivate = (member, type) => member.namedChildren.some((c) => c.type === type && /^private\b/.test(c.text));
function scriptPrivates(body) {
  return body.namedChildren.flatMap((m) => {
    // JavaScript's grammar names a field by its property, TypeScript's by its name.
    const name = field(m, 'name') ?? field(m, 'property');
    if (name?.type === 'private_property_identifier') return [{ name, uses: 'private_property_identifier' }];
    return hasPrivate(m, 'accessibility_modifier') && name ? [{ name, uses: 'property_identifier' }] : [];
  });
}

const pythonPrivates = (body) => body.namedChildren
  .map((m) => (m.type === 'decorated_definition' ? field(m, 'definition') : m))
  .filter((m) => m?.type === 'function_definition' && /^__(?!.*__$)/.test(field(m, 'name')?.text ?? ''))
  .map((m) => ({ name: field(m, 'name'), uses: 'identifier' }));

function csharpPrivates(body) {
  return body.namedChildren.filter((m) => hasPrivate(m, 'modifier') && !m.namedChildren.some((c) => c.type === 'attribute_list')).flatMap((m) => {
    if (m.type === 'method_declaration') return [{ name: field(m, 'name'), uses: 'identifier' }];
    return m.type === 'field_declaration' ? descendants(m, new Set(['variable_declarator'])).map((d) => ({ name: field(d, 'name'), uses: 'identifier' })) : [];
  });
}

const CLASSES = {
  python: { types: new Set(['class_definition']), privates: pythonPrivates },
  'c-sharp': { types: new Set(['class_declaration', 'struct_declaration', 'record_declaration']), privates: csharpPrivates },
};
const SCRIPT_CLASSES = { types: new Set(['class_declaration', 'class', 'abstract_class_declaration']), privates: scriptPrivates };

/** unused-private-member on one file the change touched: { file, tree, added, language }. */
export function scorePrivateMembers(ctx, { file, tree, added, language }) {
  const { types, privates } = CLASSES[language] ?? SCRIPT_CLASSES;
  for (const cls of descendants(tree.rootNode, types)) {
    const body = field(cls, 'body');
    const partial = cls.namedChildren.some((c) => c.type === 'modifier' && c.text === 'partial');
    if (!body || partial) continue;
    for (const { name, uses } of privates(body)) {
      const count = descendants(body, new Set([uses])).filter((n) => n.text === name.text).length;
      if (count <= 1 && inAdded(added, lineOf(name))) flag(ctx, file, name, 'unused-private-member');
    }
  }
}

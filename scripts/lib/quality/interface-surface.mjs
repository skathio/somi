// quality/interface-surface.mjs: unused-interface-surface (ISP-1), for interfaces.mjs: a function the change adds takes a parameter
// whose declared type is an interface of at least MIN_MEMBERS members, and reads so few of them that more than
// design.surface_unused_percent of them go unused. TypeScript and C#. The type is found by name, in the same file first and else as the
// one interface of that name in the repository: the gate has no type checker, so an imported alias or a generic is not followed. A
// parameter used in any way but reading a member, such as being passed on whole, is left out, since what it is passed to may use the
// rest.

import { inAdded, report } from './findings.mjs';
import { descendants, field, lineOf } from './nodes.mjs';

const SURFACE = new Set(['typescript', 'tsx', 'c-sharp']);
const MIN_MEMBERS = 5;

// A parameter's name and the simple name of its declared type, or null when it has no such type.
function typedParam(node) {
  if (node.type === 'parameter') {
    const type = field(node, 'type');
    return type?.type === 'identifier' && field(node, 'name') ? { name: field(node, 'name').text, type: type.text } : null;
  }
  const pattern = field(node, 'pattern');
  const type = field(node, 'type')?.namedChildren[0];
  return pattern?.type === 'identifier' && type?.type === 'type_identifier' ? { name: pattern.text, type: type.text } : null;
}

const PARAMS = new Set(['required_parameter', 'optional_parameter', 'parameter']);
const FUNCTIONS = new Set(['function_declaration', 'method_definition', 'function_expression', 'arrow_function', 'method_declaration', 'local_function_statement', 'constructor_declaration']);
const NAMES = new Set(['identifier', 'shorthand_property_identifier']);
const MEMBER_READ = { member_expression: ['object', 'property'], member_access_expression: ['expression', 'name'] };

// The member names a body reads from `name`, or null when it uses the name any other way.
function membersRead(body, name) {
  const read = new Set();
  for (const id of descendants(body, NAMES).filter((n) => n.text === name)) {
    const [object, member] = MEMBER_READ[id.parent?.type] ?? [];
    if (!object || field(id.parent, object)?.startIndex !== id.startIndex) return null;
    read.add(field(id.parent, member)?.text);
  }
  return read;
}

/** Keeps each typed parameter of a function the change added, with the members its body reads: { file, language, tree, added }. */
export function recordSurfaces(ctx, { file, language, tree, added }) {
  if (!SURFACE.has(language)) return;
  for (const fn of descendants(tree.rootNode, FUNCTIONS).filter((n) => inAdded(added, lineOf(n)) && field(n, 'body'))) {
    for (const p of (field(fn, 'parameters')?.namedChildren ?? []).filter((c) => PARAMS.has(c.type)).map(typedParam).filter(Boolean)) {
      const used = membersRead(field(fn, 'body'), p.name);
      if (used) ctx.shapes.surfaces.push({ file, language, line: lineOf(fn), name: field(fn, 'name')?.text ?? p.name, type: p.type, used });
    }
  }
}

/** unused-interface-surface on the parameters recordSurfaces kept. index is type-index.mjs's typeIndex; familyOf names a file's family. */
export async function scoreSurfaces(ctx, index, familyOf) {
  const limit = ctx.limits.design.surface_unused_percent;
  for (const s of ctx.shapes.surfaces) {
    const found = await index.find(s.type, s.file, familyOf(s.file));
    const members = found?.type.kind === 'interface' ? new Set(found.type.members.map((m) => m.name)) : new Set();
    if (members.size < MIN_MEMBERS) continue;
    const unused = Math.round((100 * [...members].filter((m) => !s.used.has(m)).length) / members.size);
    if (unused > limit) report(ctx, { rule: 'unused-interface-surface', file: s.file, line: s.line, name: `${s.name}(${s.type})`, value: unused, limit }, s.language);
  }
}

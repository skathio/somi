// The kinds of unit a gate check is counted in that are a file's names and types: its imported names and variables, its classes and
// interfaces with their members, its suppressing directives, its calls, and a stylesheet's rule sets. check-units.mjs says which check is counted in which.
import { typesOf } from '../../scripts/lib/quality/class-model.mjs';
import { isCppClass } from '../../scripts/lib/quality/cpp-members.mjs';
import { cssRules } from '../../scripts/lib/quality/css.mjs';
import { SCOPES, descendants, field } from '../../scripts/lib/quality/nodes.mjs';
import { isDirective } from '../../scripts/lib/quality/suppressions.mjs';

const of = (...types) => { const set = new Set(types); return (tree) => descendants(tree.rootNode, set); };
const inside = (node, types) => { for (let p = node.parent; p; p = p.parent) if (types.has(p.type)) return true; return false; };
const pythonLocal = (node) => node.type === 'assignment' && field(node, 'left')?.type === 'identifier';
const csharpLocal = (node) => node.type === 'variable_declarator' && node.parent?.parent?.type === 'local_declaration_statement';
const SUPPRESS_MESSAGE = /(^|\.)(Unconditional)?SuppressMessage(Attribute)?$/;

function isPrivate(member) {
  const name = field(member, 'name') ?? field(member, 'property');
  if (member.type === 'function_definition') return /^__(?!.*__$)/.test(name?.text ?? '');
  if (name?.type === 'private_property_identifier') return true;
  return member.namedChildren.some((c) => (c.type === 'accessibility_modifier' || c.type === 'modifier') && /^private\b/.test(c.text));
}

function isSuppression(node) {
  if (node.type === 'comment') return isDirective(node.text);
  if (node.type === 'attribute') return SUPPRESS_MESSAGE.test(field(node, 'name')?.text ?? '');
  return node.children.some((c) => c.type === 'warning') && node.children.some((c) => c.type === 'disable');
}

const types = (keep) => (tree) => typesOf(tree).filter(keep).map((t) => [t.line, t.end]);
const isClass = (t) => t.kind !== 'interface';

// A method of a class that has a base class, and in C# one marked override: the methods that can override.
function overrides(tree, language) {
  const derived = typesOf(tree).filter((t) => isClass(t) && t.bases.length > 0);
  return derived.flatMap((t) => t.members.filter((m) => m.kind === 'method' && (language !== 'c-sharp' || m.override))).map((m) => [m.line, m.end]);
}

function basesWithSubclass(tree) {
  const all = typesOf(tree);
  return all.filter((t) => isClass(t) && all.some((o) => o.bases.includes(t.name))).map((t) => [t.line, t.end]);
}

/** The kinds of unit read from a file's names, types and directives: (tree, language) to its nodes or its [first line, last line] ranges. */
export const TYPE_KINDS = Object.freeze({
  'imported name': (tree) => [...of('import_specifier', 'namespace_import')(tree), ...of('import_clause')(tree).flatMap((c) => c.namedChildren.filter((n) => n.type === 'identifier'))],
  'local variable': (tree) => of('assignment', 'variable_declarator')(tree).filter((n) => csharpLocal(n) || (pythonLocal(n) && inside(n, SCOPES))),
  'declared variable': (tree) => of('assignment', 'variable_declarator')(tree).filter((n) => n.type === 'variable_declarator' || pythonLocal(n)),
  'private member': (tree) => of('method_definition', 'field_definition', 'public_field_definition', 'method_declaration', 'field_declaration', 'function_definition')(tree).filter(isPrivate),
  class: (tree) => [...types(isClass)(tree), ...of('class_specifier', 'struct_specifier')(tree).filter(isCppClass)],
  interface: types((t) => !isClass(t)),
  'class with a base class': types((t) => isClass(t) && t.bases.length > 0),
  'base class with a subclass in its file': basesWithSubclass,
  'method that can override': overrides,
  call: of('invocation_expression'),
  'suppression': (tree) => of('comment', 'attribute', 'preproc_pragma')(tree).filter(isSuppression),
  'rule set': (tree) => cssRules(tree).map((r) => [r.line, r.end]),
});

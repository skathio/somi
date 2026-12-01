// quality/design.mjs: four guardrails on the shape of classes and interfaces, the SOLID checks a script can make without judging names
// or intent. Each limit was calibrated on the gate's twelve known-good JavaScript and TypeScript projects (benchmarks/quality/) and
// fires on at most 5% of what it checks there:
// - class-methods: a class with more than 20 methods (single responsibility), 4.7% of classes.
// - class-lines: a class of more than 400 lines of code (single responsibility), 4.7% of classes.
// - interface-members: an interface, an object type or an abstract class's abstract members over 15 (interface segregation), 2.7%.
// - type-switch (measured in type-switch.mjs): a switch, match or if/else-if chain of more than 2 branches that each test a value's type (open/closed), 0.8% of
//   functions.
// Class cohesion (47% of known-good classes), dependency direction (8.9% of modules) and flag arguments (41% of functions that take a
// boolean) fired too often to fail a change and are not here. The rules hold product code in JavaScript, TypeScript and Python, the
// languages they were calibrated on. A class or interface that was over its limit before the change, by name, is a warning when the
// change makes it worse, as a function already over a limit is; a type switch is held only where the change wrote its first test.

import { inAdded, overlaps, report } from './findings.mjs';
import { nodeLines } from './metrics.mjs';
import { typeBranches } from './type-switch.mjs';

const CLASSES = new Set(['class_declaration', 'abstract_class_declaration', 'class', 'class_definition']);
const FUNCTION_VALUES = new Set(['arrow_function', 'function_expression', 'function']);
const field = (node, name) => node.childForFieldName(name);
const nameOf = (node) => field(node, 'name')?.text ?? `<anonymous:${node.startPosition.row + 1}>`;
const span = (node) => ({ start: node.startPosition.row + 1, end: node.endPosition.row + 1 });

// A member of a class body that is a method: a method, a field holding a function, or a Python def, decorated or not.
function isMethod(member) {
  if (member.type === 'method_definition') return true;
  if (member.type === 'field_definition' || member.type === 'public_field_definition') return FUNCTION_VALUES.has(field(member, 'value')?.type);
  const def = member.type === 'decorated_definition' ? field(member, 'definition') : member;
  return def?.type === 'function_definition';
}

const ABSTRACT_METHOD = /^@(abc\.)?abstractmethod\b/m;
const members = (body) => (body?.namedChildren ?? []).filter((c) => c.type !== 'comment');

const countOf = (list, keep) => { const n = list.filter(keep).length; return n > 0 ? n : null; };
// What an interface-like declaration asks of whoever implements it, by the node's type. A type alias counts only when it names an
// object type, and a Python class only when it declares abstract methods.
const WIDTH = Object.freeze({
  interface_declaration: (node) => members(field(node, 'body')).length,
  type_alias_declaration: (node) => (field(node, 'value')?.type === 'object_type' ? members(field(node, 'value')).length : null),
  abstract_class_declaration: (node) => members(field(node, 'body')).filter((c) => c.type === 'abstract_method_signature').length,
  class_definition: (node) => countOf(members(field(node, 'body')), (c) => c.type === 'decorated_definition' && ABSTRACT_METHOD.test(c.text)),
});

/** What an interface-like declaration asks of whoever implements it, or null for a node that is not one. */
function interfaceWidth(node) {
  return WIDTH[node.type]?.(node) ?? null;
}

/** { classes: [{ name, start, end, methods, lines }], interfaces: [{ name, start, end, members }], switches: [{ start, end, branches }] }. */
export function designOf(tree) {
  const out = { classes: [], interfaces: [], switches: [] };
  const visit = (node) => {
    if (CLASSES.has(node.type)) {
      const body = field(node, 'body');
      out.classes.push({ name: nameOf(node), ...span(node), methods: members(body).filter(isMethod).length, lines: nodeLines(node) });
    }
    const width = interfaceWidth(node);
    if (width !== null) out.interfaces.push({ name: nameOf(node), ...span(node), members: width });
    const branches = typeBranches(node);
    if (branches > 0) out.switches.push({ ...span(node), branches });
    for (const c of node.namedChildren) visit(c);
  };
  visit(tree.rootNode);
  return out;
}

export const DESIGN_LANGUAGES = new Set(['javascript', 'typescript', 'tsx', 'python']);

// One declaration the change touched, against its old version by name: over the limit fails, unless it was over already, which warns
// when it grew and is left alone when it did not.
function holdShape(ctx, { file, rule, item, key, limit, old }) {
  const value = item[key];
  if (value <= limit) return;
  const was = old?.[key];
  const finding = { rule, file, line: item.start, name: item.name, value, limit, ...(was === undefined ? {} : { before: was }) };
  if (was === undefined || was <= limit) report(ctx, finding);
  else if (value > was) ctx.warnings.push(finding);
}

/** The design guardrails on one product file the change touched. before is designOf the file's old version, or null for a new file. */
export function scoreDesign(ctx, { file, tree, added, before = null, language, test = false }) {
  if (test || !DESIGN_LANGUAGES.has(language)) return;
  const limits = ctx.limits.design;
  const now = designOf(tree);
  const oldClass = new Map((before?.classes ?? []).map((c) => [c.name, c]));
  const oldInterface = new Map((before?.interfaces ?? []).map((i) => [i.name, i]));
  for (const c of now.classes.filter((x) => overlaps(added, x.start, x.end))) {
    holdShape(ctx, { file, rule: 'class-methods', item: c, key: 'methods', limit: limits.class_methods, old: oldClass.get(c.name) });
    holdShape(ctx, { file, rule: 'class-lines', item: c, key: 'lines', limit: limits.class_lines, old: oldClass.get(c.name) });
  }
  for (const i of now.interfaces.filter((x) => overlaps(added, x.start, x.end))) {
    holdShape(ctx, { file, rule: 'interface-members', item: i, key: 'members', limit: limits.interface_members, old: oldInterface.get(i.name) });
  }
  for (const s of now.switches.filter((x) => inAdded(added, x.start) && x.branches > limits.type_tests)) {
    report(ctx, { rule: 'type-switch', file, line: s.start, value: s.branches, limit: limits.type_tests });
  }
}

// quality/design.mjs: guardrails on the shape of classes and interfaces, the SOLID checks a script can make without judging names or
// intent. The first four limits were calibrated on the gate's twelve known-good JavaScript and TypeScript projects (benchmarks/quality/)
// and fire on at most 5% of what they check there:
// - class-methods: a class with more than 20 methods (single responsibility), 4.7% of classes.
// - class-lines: a class of more than 400 lines of code (single responsibility), 4.7% of classes.
// - interface-members: an interface, an object type or an abstract class's abstract members over 15 (interface segregation), 2.7%.
// - type-switch (measured in type-switch.mjs): a switch, match or if/else-if chain of more than 2 branches that each test a value's type (open/closed), 0.8% of
//   functions.
// - class-cohesion (measured in cohesion.mjs): a class whose methods fall into more than design.class_groups groups (LCOM4). It fired
//   on 47% of known-good classes when 5.4.0 measured it, so it is advice (findings.mjs) and is not held in C#.
// Dependency direction (8.9% of modules) returns as io-import-added (module-surface.mjs) and flag arguments (41% of functions that
// take a boolean) as flag-argument (flag-arguments.mjs), both advice. The rules hold product code in JavaScript, TypeScript and Python, the
// languages they were calibrated on, and in C#, where a struct and a record are classes too and the two class limits are advice, by
// C#'s own calibration (findings.mjs). A class, interface or type switch that was over its limit before the change is a warning when the
// change makes it worse, as a function already over a limit is. Each is matched to its old version by where its first line was before
// the change, or by a name that is real and unique on both sides.

import { cohesionGroups } from './cohesion.mjs';
import { inAdded, overlaps, report } from './findings.mjs';
import { nodeLines } from './metrics.mjs';
import { typeBranches } from './type-switch.mjs';

const CLASSES = new Set(['class_declaration', 'abstract_class_declaration', 'class', 'class_definition', 'struct_declaration', 'record_declaration']);
const FUNCTION_VALUES = new Set(['arrow_function', 'function_expression', 'function']);
const field = (node, name) => node.childForFieldName(name);
const nameOf = (node) => field(node, 'name')?.text ?? `<anonymous:${node.startPosition.row + 1}>`;
const span = (node) => ({ start: node.startPosition.row + 1, end: node.endPosition.row + 1 });

// A member of a class body that is a method: a method, a field holding a function, or a Python def, decorated or not.
function isMethod(member) {
  if (member.type === 'method_definition' || member.type === 'method_declaration') return true;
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

/** { classes: [{ name, start, end, methods, lines, groups }], interfaces: [{ name, start, end, members }], switches: [{ start, end, branches }] }. */
export function designOf(tree) {
  const out = { classes: [], interfaces: [], switches: [] };
  const visit = (node) => {
    if (CLASSES.has(node.type)) {
      const body = field(node, 'body');
      out.classes.push({ name: nameOf(node), ...span(node), methods: members(body).filter(isMethod).length, lines: nodeLines(node), groups: cohesionGroups(node) });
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

export const DESIGN_LANGUAGES = new Set(['javascript', 'typescript', 'tsx', 'python', 'c-sharp']);

const ANONYMOUS = /^<anonymous:/;
// A declaration's old version: the one whose first line the change left where it was, traced through what the change inserted and
// removed above it; or, when the change rewrote that line, the one of the same name, if the name is real and unique on both sides.
function oldVersion(item, now, before, toOld) {
  const line = toOld(item.start);
  const placed = line === null ? undefined : before.find((o) => o.start === line);
  if (placed || ANONYMOUS.test(item.name ?? '')) return placed;
  const named = (list) => list.filter((x) => x.name === item.name);
  return named(now).length === 1 && named(before).length === 1 ? named(before)[0] : undefined;
}

// One declaration the change touched, against its old version: over the limit fails, unless it was over already, which warns when it
// grew and is left alone when it did not. A type switch has no name, so a new one is one whose first test the change wrote.
function holdShape(ctx, { file, rule, item, key, limit, old }, language) {
  const value = item[key];
  if (value <= limit) return;
  const was = old?.[key];
  const finding = { rule, file, line: item.start, ...(item.name ? { name: item.name } : {}), value, limit, ...(was === undefined ? {} : { before: was }) };
  if (was === undefined || was <= limit) report(ctx, finding, language);
  else if (value > was) ctx.warnings.push(finding);
}

/**
 * The design guardrails on one product file the change touched. before is designOf the file's old version, or null for a new file, and
 * toOld maps a line of the new version to its line in the old one, or null for a line the change added.
 */
export function scoreDesign(ctx, { file, tree, added, before = null, toOld = (line) => line, language, test = false }) {
  if (test || !DESIGN_LANGUAGES.has(language)) return;
  const limits = ctx.limits.design;
  const now = designOf(tree);
  const was = { classes: before?.classes ?? [], interfaces: before?.interfaces ?? [], switches: before?.switches ?? [] };
  const touched = (list) => list.filter((x) => overlaps(added, x.start, x.end));
  for (const c of touched(now.classes)) {
    const old = oldVersion(c, now.classes, was.classes, toOld);
    holdShape(ctx, { file, rule: 'class-methods', item: c, key: 'methods', limit: limits.class_methods, old }, language);
    holdShape(ctx, { file, rule: 'class-lines', item: c, key: 'lines', limit: limits.class_lines, old }, language);
    if (language !== 'c-sharp') holdShape(ctx, { file, rule: 'class-cohesion', item: c, key: 'groups', limit: limits.class_groups, old }, language);
  }
  for (const i of touched(now.interfaces)) {
    holdShape(ctx, { file, rule: 'interface-members', item: i, key: 'members', limit: limits.interface_members, old: oldVersion(i, now.interfaces, was.interfaces, toOld) }, language);
  }
  for (const sw of touched(now.switches)) {
    const old = inAdded(added, sw.start) ? undefined : was.switches.find((o) => o.start === toOld(sw.start));
    holdShape(ctx, { file, rule: 'type-switch', item: sw, key: 'branches', limit: limits.type_tests, old }, language);
  }
}

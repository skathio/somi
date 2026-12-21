// quality/query-writes.mjs: query-name-writes (Clean Code N7 and CH3-15: a name says what a function does, and a query has no hidden
// side effects), in JavaScript, TypeScript, Python and C#. A function the change added, named as a query (get, is, has or find, then a
// capital or an underscore), whose own body writes state: it assigns a field of this or self, assigns a name its module declares, uses
// delete or del, declares a Python global, or calls a writer on something it did not create itself. Writing to a local it made is how
// a query builds its answer, so that is not one, and nor, by the audit of 2026-12-17, are two more ways of building it: filling a
// parameter the function then returns (an accumulator), and setting a cache the function returns early once it is set (memoisation).
// A test's helpers are not held to it.

import { declaredIn } from './bindings.mjs';
import { inAdded } from './findings.mjs';
import { SCOPES, descendants, field, flag, lineOf } from './nodes.mjs';

const QUERY = /^([gG]et|[iI]s|[hH]as|[fF]ind)[A-Z_]/;
const FUNCTIONS = new Set(['function_declaration', 'method_definition', 'function_definition', 'method_declaration']);
const WRITERS = new Set(['save', 'write', 'insert', 'update', 'remove', 'delete', 'push', 'set']);
const FIELD = /^(this|self)\s*\./;
const ASSIGNMENTS = ['assignment_expression', 'augmented_assignment_expression', 'assignment', 'augmented_assignment'];
const CALLS = ['call_expression', 'call', 'invocation_expression'];

// What a name or call writes to: its left side, or the object a method is called on, with the method's name.
const assigned = (n, own) => {
  const target = field(n, 'left');
  if (own.cached.has(target?.text)) return false;
  return FIELD.test(target?.text ?? '') || (target?.type === 'identifier' && own.module.has(target.text) && !own.all.has(target.text));
};
function called(n, own) {
  const callee = field(n, 'function')?.text ?? '';
  const dot = callee.lastIndexOf('.');
  const object = callee.slice(0, dot);
  if (own.accumulators.has(object) || own.cached.has(object)) return false;
  return dot > 0 && WRITERS.has(callee.slice(dot + 1).toLowerCase()) && !own.created.has(callee.split('.')[0]);
}

const RETURNS = new Set(['return_statement']);
const returned = (node) => descendants(node, RETURNS, SCOPES).map((r) => r.namedChildren[0]?.text).filter(Boolean);
const IFS = new Set(['if_statement']);
const mentions = (text, name) => new RegExp(`(^|[^\\w.])${name.replace(/[.$]/g, '\\$&')}([^\\w]|$)`).test(text);
// What a function returns early when its condition names it, as `if (cache) return cache;` does: the caches it keeps.
const cachedIn = (body) => new Set(descendants(body, IFS, SCOPES).flatMap((i) => {
  const condition = field(i, 'condition')?.text ?? '';
  return returned(field(i, 'consequence') ?? i).filter((name) => mentions(condition, name));
}));

const WRITES = Object.freeze({
  ...Object.fromEntries(ASSIGNMENTS.map((type) => [type, assigned])),
  ...Object.fromEntries(CALLS.map((type) => [type, called])),
  unary_expression: (n) => n.child(0)?.type === 'delete',
  delete_statement: () => true,
  global_statement: () => true,
});
const WRITE_TYPES = new Set(Object.keys(WRITES));

/** query-name-writes on one file the change touched: { file, tree, added }. */
export function scoreQueryWrites(ctx, { file, tree, added, test = false }) {
  if (test) return;
  const module = new Set(declaredIn(tree.rootNode).map((d) => d.node.text));
  for (const fn of descendants(tree.rootNode, FUNCTIONS)) {
    const name = field(fn, 'name');
    if (!QUERY.test(name?.text ?? '') || !inAdded(added, lineOf(fn))) continue;
    const names = declaredIn(fn);
    const body = field(fn, 'body') ?? fn;
    const results = new Set(returned(body));
    const own = {
      module, all: new Set(names.map((d) => d.node.text)), created: new Set(names.filter((d) => !d.param).map((d) => d.node.text)),
      accumulators: new Set(names.filter((d) => d.param && results.has(d.node.text)).map((d) => d.node.text)), cached: cachedIn(body),
    };
    const writes = descendants(body, WRITE_TYPES, SCOPES).some((n) => WRITES[n.type](n, own));
    if (writes) flag(ctx, file, name, 'query-name-writes');
  }
}

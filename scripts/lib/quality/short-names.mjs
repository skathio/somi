// quality/short-names.mjs: scoped-short-name (Clean Code N5: the length of a name should match the size of its scope), in JavaScript,
// TypeScript, Python and C#. A variable or parameter the change declared, of one or two characters, whose scope runs on for more than
// names.short_name_span lines after it: to the end of its function for a parameter, to the end of the block it is declared in for a
// local. The short names every reader knows are left out.

import { declaredIn, scopesOf } from './bindings.mjs';
import { inAdded, report } from './findings.mjs';
import { SCOPES, endOf, lineOf } from './nodes.mjs';

const MAX_LENGTH = 2;
const ALLOWED = new Set(['i', 'j', 'k', 'n', 'x', 'y', 'z', 'e', '_', 'id', 'ok', 'db', 'fs', 'io', 'np', 'pd', 't']);
const BLOCKS = new Set(['statement_block', 'block', 'program', 'module', 'compilation_unit', ...SCOPES]);

// The node a local's scope ends with: the nearest block or function around it.
function blockOf(node) {
  let n = node.parent;
  while (n && !BLOCKS.has(n.type)) n = n.parent;
  return n ?? node;
}

/** scoped-short-name on one file the change touched: { file, tree, added }. */
export function scoreShortNames(ctx, { file, tree, added }) {
  const limit = ctx.limits.names.short_name_span;
  for (const scope of scopesOf(tree)) {
    for (const { node, param } of declaredIn(scope)) {
      const short = node.text.length <= MAX_LENGTH && !ALLOWED.has(node.text);
      const span = endOf(param ? scope : blockOf(node)) - lineOf(node);
      if (short && span > limit && inAdded(added, lineOf(node))) report(ctx, { rule: 'scoped-short-name', file, line: lineOf(node), name: node.text, value: span, limit });
    }
  }
}

// quality/lost-cause.mjs: lost-cause (Ruff B904, ESLint preserve-caught-error), for handlers.mjs, in Python, JavaScript and TypeScript:
// a new error raised in a handler without the one it caught: no `from`, and neither `{ cause }` nor the caught error among its
// arguments.

import { pythonCaught } from './broad-catch.mjs';
import { inAdded } from './findings.mjs';
import { descendants, field, flag, lineOf, own, statements } from './nodes.mjs';

const PY_EXCEPT = new Set(['except_clause', 'except_group_clause']);

// A raise with an error and no `from`. Raising the caught error again is not a new error.
/** lost-cause on one Python file the change touched: { file, tree, added }. */
export function scorePythonCauses(ctx, { file, tree, added }) {
  for (const clause of descendants(tree.rootNode, PY_EXCEPT)) {
    const { alias } = pythonCaught(clause);
    for (const r of own(clause, ['raise_statement'])) {
      const raised = r.namedChildren.find((c) => c.type !== 'comment' && c !== field(r, 'cause'));
      if (raised && !field(r, 'cause') && raised.text !== alias && inAdded(added, lineOf(r))) flag(ctx, file, r, 'lost-cause');
    }
  }
}

// A thrown new error keeps the caught one when an argument is that error, or an object holding a cause.
function keepsCause(created, caught) {
  const args = statements(field(created, 'arguments'));
  const hasCause = (o) => o.namedChildren.some((p) => (p.type === 'pair' && field(p, 'key')?.text === 'cause') || (p.type === 'shorthand_property_identifier' && p.text === 'cause'));
  return args.some((a) => (a.type === 'identifier' && a.text === caught) || (a.type === 'object' && hasCause(a)));
}

/** lost-cause on one JavaScript or TypeScript file the change touched: { file, tree, added }. */
export function scoreScriptCauses(ctx, { file, tree, added }) {
  for (const clause of descendants(tree.rootNode, new Set(['catch_clause']))) {
    const caught = field(clause, 'parameter');
    if (caught?.type !== 'identifier') continue;
    for (const t of own(field(clause, 'body'), ['throw_statement'])) {
      const created = t.namedChildren.find((c) => c.type !== 'comment');
      if (created?.type === 'new_expression' && !keepsCause(created, caught.text) && inAdded(added, lineOf(t))) flag(ctx, file, t, 'lost-cause');
    }
  }
}

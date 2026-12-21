// quality/async-void.mjs: async-void (Sonar S3168), C#: an async method that returns void, whose exceptions nobody can await or catch.
// Sonar's exceptions that the syntax shows are left out: an override or a virtual method, an event handler shaped (object, ...EventArgs),
// and a name of the form On[A-Z]. One that implements an interface cannot be told from the syntax alone, so it is reported like any
// other. The rule fails a change, by its calibration (findings.mjs).

import { inAdded } from './findings.mjs';
import { descendants, field, flag, lineOf } from './nodes.mjs';

const modifiers = (method) => method.namedChildren.filter((c) => c.type === 'modifier').map((c) => c.text);
const typeOf = (parameter) => field(parameter, 'type')?.text ?? '';

function isHandler(method) {
  const params = field(method, 'parameters')?.namedChildren.filter((c) => c.type === 'parameter') ?? [];
  return params.length === 2 && /^(object|Object|System\.Object)\??$/.test(typeOf(params[0])) && /EventArgs$/.test(typeOf(params[1]));
}

function isAsyncVoid(method) {
  const own = modifiers(method);
  if (!own.includes('async') || field(method, 'returns')?.text !== 'void' || own.includes('override') || own.includes('virtual')) return false;
  return !/^On[A-Z]/.test(field(method, 'name')?.text ?? '') && !isHandler(method);
}

/** async-void on one C# file the change touched: { file, tree, added }. It is reported on the method's name. */
export function scoreAsyncVoid(ctx, { file, tree, added }) {
  for (const method of descendants(tree.rootNode, new Set(['method_declaration']))) {
    const name = field(method, 'name');
    if (name && inAdded(added, lineOf(name)) && isAsyncVoid(method)) flag(ctx, file, name, 'async-void');
  }
}

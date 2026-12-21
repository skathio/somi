// quality/bare-errors.mjs: bare-error (Clean Code CH7-4: provide context with exceptions; Ruff TRY002 for Python), in JavaScript,
// TypeScript and Python. A throw the change added of one of the language's own error classes with no arguments, such as
// throw new Error() or throw new TypeError(), which tells whoever reads the log nothing; and a Python raise of the base Exception class
// itself, with or without a message, where a specific class would say what went wrong. A project's own error class is left alone: on
// the calibration projects every one thrown with no arguments carried its message in its own constructor.

import { inAdded } from './findings.mjs';
import { descendants, field, flag, lineOf } from './nodes.mjs';

const BASE = 'Exception';

const BUILT_IN = new Set(['Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'EvalError', 'URIError', 'AggregateError']);
const bareNew = (thrown) => thrown?.type === 'new_expression' && BUILT_IN.has(field(thrown, 'constructor')?.text) && !field(thrown, 'arguments')?.namedChildCount;
const baseRaised = (raised) => (raised?.type === 'call' ? field(raised, 'function') : raised)?.text === BASE;
const BARE = { throw_statement: bareNew, raise_statement: baseRaised };

/** bare-error on one file the change touched: { file, tree, added, language }. */
export function scoreBareErrors(ctx, { file, tree, added, language }) {
  if (language === 'c-sharp') return;
  for (const n of descendants(tree.rootNode, new Set(Object.keys(BARE)))) {
    if (BARE[n.type](n.namedChildren[0]) && inAdded(added, lineOf(n))) flag(ctx, file, n, 'bare-error');
  }
}

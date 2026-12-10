// quality/override-rules.mjs: what overrides.mjs says of one override, once it has found the base method it replaces: degenerate-override,
// override-arity and concrete-override, each in the languages overrides.mjs names.

import { report } from './findings.mjs';

const DEGENERATE = new Set(['empty', 'throws']);
const ARITY = new Set(['javascript', 'python']);
const CONCRETE = new Set(['typescript', 'tsx', 'python', 'c-sharp']);

const drops = (child, base) => !child.rest && child.total < base.total;
const finding = (rule, file, m) => ({ rule, file, line: m.line, name: m.name, value: 1, limit: 0 });

/** The three checks on one override `method` and the `base` method it replaces. */
export function judge(ctx, { file, language, method, base }) {
  if (DEGENERATE.has(method.body) && base.body === 'works') report(ctx, finding('degenerate-override', file, method), language);
  if (ARITY.has(language) && (drops(method.params, base.params) || method.params.required > base.params.required)) {
    report(ctx, { ...finding('override-arity', file, method), value: method.params.total, limit: base.params.total }, language);
  }
  if (CONCRETE.has(language) && base.body === 'works') report(ctx, finding('concrete-override', file, method), language);
}

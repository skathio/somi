// quality/override-rules.mjs: what overrides.mjs says of one override, once it has found the base method it replaces: degenerate-override
// and override-arity, each in the languages overrides.mjs names.

import { report } from './findings.mjs';

const DEGENERATE = new Set(['empty', 'throws']);
const ARITY = new Set(['javascript', 'python']);

const drops = (child, base) => !child.rest && child.total < base.total;
// JavaScript passes a function any number of arguments, so an override that takes fewer than its base fails no call; one that needs
// more than its base does. Python raises on both.
const breaksCalls = (language, child, base) => child.required > base.required || (language === 'python' && drops(child, base));
const finding = (rule, file, m) => ({ rule, file, line: m.line, name: m.name, value: 1, limit: 0 });

/** The two checks on one override `method` and the `base` method it replaces. */
export function judge(ctx, { file, language, method, base }) {
  if (DEGENERATE.has(method.body) && base.body === 'works') report(ctx, finding('degenerate-override', file, method), language);
  if (ARITY.has(language) && breaksCalls(language, method.params, base.params)) {
    report(ctx, { ...finding('override-arity', file, method), value: method.params.total, limit: base.params.total }, language);
  }
}

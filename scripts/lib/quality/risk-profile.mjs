// quality/risk-profile.mjs: the repo report's risk profile (Heitlager, Kuipers and Visser's model of maintainability): the share of the
// product functions' lines that sit in functions within the complexity limit, over it, and far over it, past the relaxed level's limit,
// with the share of product code inside copies. Each function is weighed by its lines, since an average hides the parts at high risk.
// The largest function is named beside it, as one generated or table-like function can set the figures of a small repository alone.
// It is a report, so nothing fails on it.

const share = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 1000 : 0);

/**
 * { lines, within, over, far_over, copied, largest } for product functions [{ file, line, name, kind, cognitive, lines }]. limit is the
 * function complexity limit and far the one past which a function is far over it; codeLines and copiedLines are the product code's
 * lines and those inside copies.
 */
export function riskProfile(functions, { limit, far, codeLines, copiedLines }) {
  const product = functions.filter((f) => f.kind !== 'test');
  const lines = product.reduce((n, f) => n + f.lines, 0);
  const sum = (keep) => product.filter(keep).reduce((n, f) => n + f.lines, 0);
  const top = Math.max(limit, far);
  const largest = product.reduce((a, f) => (!a || f.lines > a.lines ? f : a), null);
  return {
    lines,
    within: share(sum((f) => f.cognitive <= limit), lines),
    over: share(sum((f) => f.cognitive > limit && f.cognitive <= top), lines),
    far_over: share(sum((f) => f.cognitive > top), lines),
    copied: share(Math.min(copiedLines, codeLines), codeLines),
    largest: largest ? { file: largest.file, line: largest.line, name: largest.name, lines: largest.lines } : null,
  };
}

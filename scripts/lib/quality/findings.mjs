// quality/findings.mjs: where a finding goes. A rule that has been calibrated on known-good code fails a change. A rule that has not
// yet, or whose false alarms on that code were too many to fail on, is advice: it is reported with the warnings and fails nothing.
// Which is which is fixed here and is not configuration, so a project cannot turn a failing rule into advice. The rules the audit of
// 2026-12-17 removed (benchmarks/quality/records/audit-2026-12-17.md) are not run at all.

const ADVISORY = Object.freeze(new Set([
  'options', 'unanalyzed',
  'empty-catch', 'log-only-catch', 'rethrow-catch', 'skipped-test', 'console', 'unused-binding',
  'unused-export', 'unused-import', 'import-fan-out', 'file-lines', 'file-added-lines',
  // The checks 5.5.0 added whose share of units or of files flagged at HEAD, or of recent commits reported on, was over 5% on a corpus
  // they apply to, in benchmarks/quality/records/calibration-2026-12.md. The others fail a change. A later release may move one only
  // on a benchmark that shows it pays.
  'identical-branches', 'explicit-any', 'non-null-assertion', 'condition-complexity', 'export-growth', 'numbered-sibling-name',
  'uncovered-added-lines', 'css-empty-block',
  // These four are over 5% only by their share of units: the catch clauses, raises in a handler, conditional expressions and base
  // classes they flag are few files and commits, and more than one in twenty of their kind.
  'broad-catch', 'lost-cause', 'nested-ternary', 'base-names-derived',
  // The rules the audit of 2026-12-17 moved from failing to advice: none of their fires there was a defect. module-state flagged a React
  // external store and the reset of state that already existed, query-name-writes an accumulator and a cache, css-ids the `#root` mount
  // point, css-important theme overrides and the reduced-motion reset, and css-compound over-qualified selectors that work.
  'module-state', 'query-name-writes', 'css-ids', 'css-important', 'css-compound',
]));

// Rules that fail in the languages they were calibrated on and are advice in a language the gate has only now extended them to, because
// that language's own rate was over 5% (calibration-2026-12.md). C#'s interface-members flags 7.0% of interfaces, all of them fluent
// configuration builders that are wide on purpose, so it is advice there.
// C++'s two class limits are over 5% too: at HEAD class-methods flags 6.9% of leveldb's product files and 20.9% of re2's, and class-lines
// is reported on 4 of leveldb's last 40 commits. commented-out-code, unreachable-code and
// identical-functions flag at most 5% of the product files there and on spdlog, fmt and googletest, so they fail in C++ as elsewhere.
const ADVISORY_IN = Object.freeze({
  python: Object.freeze(new Set(['cycle'])),
  'c-sharp': Object.freeze(new Set(['class-methods', 'class-lines', 'interface-members'])),
  cpp: Object.freeze(new Set(['class-methods', 'class-lines'])),
});

/** A finding as a violation or a warning, by its rule and the language of its file. In a benchmark, code the parser cannot follow fails. */
export function report(ctx, finding, language = null) {
  const advice = (ADVISORY.has(finding.rule) || Boolean(ADVISORY_IN[language]?.has(finding.rule))) && !(finding.rule === 'unanalyzed' && ctx.mode === 'benchmark');
  (advice ? ctx.warnings : ctx.violations).push(finding);
}

export const inAdded = (added, line) => added.some(([a, b]) => line >= a && line <= b);
export const overlaps = (added, first, last) => added.some(([a, b]) => a <= last && b >= first);

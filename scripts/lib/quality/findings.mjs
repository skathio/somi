// quality/findings.mjs: where a finding goes. A rule that has been calibrated on known-good code fails a change. A rule that has not
// yet, or whose false alarms on that code were too many to fail on, is advice: it is reported with the warnings and fails nothing.
// Which is which is fixed here and is not configuration, so a project cannot turn a failing rule into advice.

const ADVISORY = Object.freeze(new Set([
  'options', 'unanalyzed',
  'empty-catch', 'log-only-catch', 'rethrow-catch', 'skipped-test', 'test-without-assertion', 'console', 'unused-binding', 'pass-through',
  'unused-export', 'unused-import', 'import-fan-out', 'cycle-grown', 'file-lines', 'file-functions', 'file-added-lines',
  // The checks 5.5.0 added whose share of units or of files flagged at HEAD, or of recent commits reported on, was over 5% on a corpus
  // they apply to, in benchmarks/quality/records/calibration-2026-12.md. The others fail a change. A later release may move one only
  // on a benchmark that shows it pays.
  'todo-added', 'empty-function', 'identical-branches', 'explicit-any', 'non-null-assertion', 'condition-complexity', 'concrete-override',
  'unused-interface-surface', 'class-cohesion', 'flag-argument', 'export-growth', 'double-negative', 'env-read', 'scoped-short-name',
  'numbered-sibling-name', 'single-use-indirection', 'hotspot', 'co-change', 'uncovered-added-lines', 'css-empty-block',
  // These five are over 5% only by their share of units: the catch clauses, raises in a handler, conditional expressions, abstract
  // classes and base classes they flag are few files and commits, and more than one in twenty of their kind.
  'broad-catch', 'lost-cause', 'nested-ternary', 'speculative-interface', 'base-names-derived',
  // A spread of a package the project already imports in more files than the limit: over 5% of an application's commits, in the
  // record's measurement of the two spread checks, and composition with its framework rather than coupling. See dependency-spread.mjs.
  'established-dependency-spread',
  // The test-size checks of calibration-2026-12-deliver.md: each reported on over 5% of the JavaScript and TypeScript corpus's recent
  // commits. Its two disguise checks were at 0% everywhere and fail.
  'test-heavy-change', 'test-files-added',
]));

// Rules that fail in the languages they were calibrated on and are advice in a language the gate has only now extended them to, because
// that language's own rate was over 5% (calibration-2026-12.md). C#'s type-switch was at or under it, so it fails. C#'s interface-members
// flags 7.0% of interfaces, all of them fluent configuration builders that are wide on purpose, so it is advice there.
const ADVISORY_IN = Object.freeze({
  python: Object.freeze(new Set(['cycle'])),
  'c-sharp': Object.freeze(new Set(['class-methods', 'class-lines', 'interface-members'])),
});

/** A finding as a violation or a warning, by its rule and the language of its file. In a benchmark, code the parser cannot follow fails. */
export function report(ctx, finding, language = null) {
  const advice = (ADVISORY.has(finding.rule) || Boolean(ADVISORY_IN[language]?.has(finding.rule))) && !(finding.rule === 'unanalyzed' && ctx.mode === 'benchmark');
  (advice ? ctx.warnings : ctx.violations).push(finding);
}

export const inAdded = (added, line) => added.some(([a, b]) => line >= a && line <= b);
export const overlaps = (added, first, last) => added.some(([a, b]) => a <= last && b >= first);

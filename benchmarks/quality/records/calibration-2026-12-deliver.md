# Calibration of the disguise and test-size checks, 2026-12-11

Four checks join the quality gate, all aimed at what a staged build left behind. On one 180-line change, about 60 lines of it product code, `/somi-deliver` wrote about 550 lines of tests in three new test files. It also rewrote `a && b` as `[a, b].every(Boolean)`, a form the condition count does not see.

- `disguised-condition` flags a list literal that is the receiver of `.every(Boolean)` or `.some(Boolean)`, which is `&&` or `||` over its items. It is JavaScript and TypeScript product code only.
- `single-item-chain` flags a list literal of one item, not a spread, that is the receiver of `filter`, `map`, `flatMap`, `join`, `every`, `some`, `find` or `reduce`. It is JavaScript and TypeScript product code only.
- `test-heavy-change` flags a change that adds at least 20 non-blank product lines and more than `change.test_ratio` times as many non-blank test lines. The limit is 3 / 4 / 6.
- `test-files-added` flags a change that makes more than `change.test_files_added` new test files. The limit is 2 / 3 / 5.

The rule is the one in [calibration-2026-12](calibration-2026-12.md). A check fails a change when each of its shares is at most 5% on every corpus it applies to; any other check is advice, which is always reported and never fails. The split is in `scripts/lib/quality/findings.mjs` (`ADVISORY`) and is not configuration.

## Corpus and method

These are the same 23 projects at the same commits as calibration-2026-12, cloned in full. Each was measured with `node benchmarks/quality/calibrate-checks.mjs <clone> --corpus js|py|cs --head --commits 30`:
- **Flagged at HEAD:** the whole tree is scored as one change that adds it, and the share is the product files flagged.
- **Recent commits:** the last 30 non-merge commits that touched the corpus language, each scored against its parent at the commit-scope defaults, and the share is the commits reported on. Zustand had 29.

**A commit is the unit for the two change-level checks.** A whole tree added at once is one change of every file, so it says nothing about one change's tests. Their share at HEAD is given as 0.0% and is not read.

**Units for the two disguise checks.** Their unit is a call. `check-units.mjs` counts no call units in the JavaScript family, the same gap that left calibration-2026-12 measuring `console`'s unit share in C# only. With no flagged file and no flagged commit, the unit share cannot be above 0 either.

A text search of the clones for `].every(Boolean)`, `].some(Boolean)` and a one-item list chained to one of these methods found no product-code match outside a spread. That is consistent with the zero below.

## Results

| Check | Corpus | Highest share at HEAD | Recent commits it reports on | Commits | Files flagged at HEAD | Verdict |
|---|---|---|---|---|---|---|
| `disguised-condition` | JavaScript/TypeScript | 0.0% | 0.0% | 0 of 359 | 0 of 4123 product files | fails |
| `single-item-chain` | JavaScript/TypeScript | 0.0% | 0.0% | 0 of 359 | 0 of 4123 product files | fails |
| `test-heavy-change` | JavaScript/TypeScript | 0.0% | 10.3% | 37 of 359 | — | advice |
| `test-heavy-change` | Python | 0.0% | 3.3% | 8 of 240 | — | advice |
| `test-heavy-change` | C# | 0.0% | 2.2% | 2 of 90 | — | advice |
| `test-files-added` | JavaScript/TypeScript | 0.0% | 5.8% | 21 of 359 | — | advice |
| `test-files-added` | Python | 0.0% | 0.8% | 2 of 240 | — | advice |
| `test-files-added` | C# | 0.0% | 1.1% | 1 of 90 | — | advice |

## Reading

- **The two disguise checks fail a change.** Well-kept projects do not write either form, and on this corpus no change added one. They are the only checks here aimed at a form written to pass the gate, so a false alarm would cost little: the honest form is always available.
- **The two test-size checks are advice in every language.** Each is over 5% on JavaScript and TypeScript, the corpus the staged builds write most.
  - `test-heavy-change` reported on 37 commits. Vue core and axios account for 19 of them. Why those commits are test-heavy was not read from them.
  - `test-files-added` reported on 21. date-fns accounts for 9 of its 30 commits and svelte for 6. What those commits added was not read.
  - A later release may make either fail once a somi-bench run shows it pays, as the 5.5.0 policy allows.
- **They are still reported on every change.** A staged run reads the gate's advice, and so does the maintainer on a pull request.

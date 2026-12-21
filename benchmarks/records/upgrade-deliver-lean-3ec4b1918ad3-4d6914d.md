# Benchmark record: upgrade

- Session model: claude-sonnet-5-5, low tier claude-haiku-5-5, high tier claude-opus-5-5
- Rule hash: 3ec4b1918ad32afcf853c57fca87cd454e01cbbfbb6c9027aa8422919b09f917
- Host: {"cpu":"Intel(R) Core(TM) i7-6700HQ CPU @ 2.60GHz","cores":8,"memGb":15,"os":"6.8.0-151-generic","node":"v26.2.0"}
- Draws recorded: 40 of 40. Dollars are the CLI's estimate.

## Results first

Ranked by strict successes, then by correct work with valid tests, then by cost (within 10% is a tie). Tests are valid when the cases that pass on the reference solution kill at least 60% of its mutants; a case that fails on the reference does not count.

| Rank | Arm | Draws | Hidden tests pass | Own tests valid | Both | Quality gate | Strict successes | Mean dollars | On the cost front |
|---|---|---|---|---|---|---|---|---|---|
| 1 | deliver-prev | 20 | 19 | 19 | 18 | 18 | 16 | 1.471 | yes |
| 2 | deliver-rc | 20 | 20 | 12 | 12 | 3 | 3 | 0.530 | yes |

## Arms

| Arm | Draws | Solved | pass@1 | pass^k | Weighted per solved | Dollars per solved | Minutes per solved | Labels |
|---|---|---|---|---|---|---|---|---|
| deliver-prev | 20 | 19 | n/a | n/a | 1105858 | 1.548 | 9.9 | {"finished":19,"stopped-at-gate:budget":1} |
| deliver-rc | 20 | 20 | n/a | n/a | 313167 | 0.530 | 2.8 | {"finished":20} |

## By segment

Each segment is reported on its own and has its own guard. Moves to the high tier are the draws that the high tier's model served in part.

| Segment | Arm | Tasks | Draws | Solved | Dollars per solved | Minutes per solved | Moves to the high tier |
|---|---|---|---|---|---|---|---|
| medium | deliver-prev | 5 | 20 | 19 | 1.548 | 9.9 | 4 of 20 |
| medium | deliver-rc | 5 | 20 | 20 | 0.530 | 2.8 | 0 of 20 |

## Against deliver-prev

Ratios are per draw, blocked by task, with a 90% interval.

| Arm | Weighted tokens | Dollars | Wall time |
|---|---|---|---|
| deliver-rc | 0.30 (0.25 to 0.35) | 0.36 (0.32 to 0.42) | 0.30 (0.24 to 0.36) |

## Deliver results

Each draw's final workflow result, read from its kept .output file, or from the task notification when that arrived whole. Needs-attention only from trace.open: the run stopped on an unmet request line with every other check clean.

| Arm | Draws with a result | Done | Needs-attention | Needs-attention only from trace.open | Lines left open | Draws where close-open closed lines | Draws where the gate skipped |
|---|---|---|---|---|---|---|---|
| deliver-prev | 19 of 20 | 12 | 7 | 0 | 0 | 0 | 0 |
| deliver-rc | 0 of 20 | 0 | 0 | 0 | 0 | 0 | 0 |

| Arm | Draws with notes or declined read | Trace notes | Declined, contradicts the request | Declined, needs a decision | Declined, out of scope | Declined, other reason |
|---|---|---|---|---|---|---|
| deliver-prev | 19 | 104 | 0 | 2 | 0 | 0 |

## New metrics: clean-code rules

Violations per 100 changed lines of each rule the clean-code candidate joined to its gate, on every arm's JavaScript, TypeScript and Python draws. Changed lines are the lines a draw added or changed in product files of those languages, from the workspace's first commit. These figures never decide a strict success.

| Arm | Draws measured | Changed lines | class-methods per 100 changed lines |
|---|---|---|---|
| deliver-prev | 16 | 3562 | 0.00 |
| deliver-rc | 16 | 3237 | 0.00 |

- C# draws, not measured: MD4-audit-cs (8 draws).

## Upgrade verdict

deliver-rc against deliver-prev, both sending /somi:somi-deliver on the medium tasks, per draw and blocked by task, with a 90% interval. Strict success is scored with the frozen gate at the pin. The bar, set by the maintainer before any result: dollars at most 0.5x, wall minutes at most 0.5x, and strict successes at most 1 lower in every 10 draws of the previous release.

| Candidate | Dollars | Wall minutes | Strict successes (previous) | Clears the bar | Why not |
|---|---|---|---|---|---|
| deliver-rc | 0.36 (0.32 to 0.42) | 0.30 (0.24 to 0.36) | 3 (16) | no | strict successes 3 against the baseline's 16, more than 2 lower |

## Size and disguised code

What each arm wrote, by the candidate's own gate on each draw's work: product and test lines added in any language the gate parses, test files created, and disguise findings (disguised-condition and single-item-chain), which read JavaScript and TypeScript only. Failing findings and advice are per 100 product lines; the test-size checks are advice. This verdict is reported beside the release verdict and does not decide it. The bar, set by the maintainer before any result: strict successes at most 1 lower in every 10 draws of the previous release, test lines per product line at most 0.8x the previous release's (pooled per arm, with a leave-one-task-out 90% interval), 0 disguise findings in the candidate's work, and dollars at most 1.0x.

| Arm | Draws scored | Mean product lines | Mean test lines | Test lines per product line | Mean new test files | Disguise findings | Failing per 100 | Advice per 100 | Mean wall minutes |
|---|---|---|---|---|---|---|---|---|---|
| deliver-prev | 20 | 221.6 | 432.8 | 1.95 | 2.3 | 0 | 0.05 | 0.00 | 9.4 |
| deliver-rc | 20 | 206.1 | 209.8 | 1.02 | 1.3 | 0 | 0.07 | 0.00 | 2.8 |

| Candidate | Test lines per product line | Disguise findings (previous) | Dollars | Strict successes (previous) | Clears the bar | Why not |
|---|---|---|---|---|---|---|
| deliver-rc | 0.52 (0.40 to 0.67) | 0 (0) | 0.36 (0.32 to 0.42) | 3 (16) | no | strict successes 3 against the baseline's 16, more than 2 lower |

Rule tests and mutants: the rule-test lines each arm wrote before the build, in draws where every milestone's rule file was read, and the reference's mutants that each arm's own tests killed, pooled over its draws.

| Arm | Draws with all rule files | Partial, some rule files unnamed | No rule file named | Mean rule-test lines | Mutants killed |
|---|---|---|---|---|---|
| deliver-prev | 19 | 0 | 1 | 380.6 | 84 of 84 (1.00) |
| deliver-rc | 0 | 0 | 20 | n/a | 65 of 79 (0.82) |

| Rule | deliver-prev | deliver-rc |
|---|---|---|
| clone | 0 | 3 |
| unanalyzed | 2 | 0 |

## Own tests

Tests each draw added or changed, run case by case on the reference solution and on each of its recorded mutants. A case that fails on the reference pins something the reference does differently, often a detail the task leaves open, and is left out. Mutants are counted for draws with at least one agreeing case.

| Arm | Draws with tests | Cases agreeing with the reference | Mutants killed |
|---|---|---|---|
| deliver-prev | 20 of 20 | 745 of 788 (95%) | 84 of 84 (100%) |
| deliver-rc | 20 of 20 | 274 of 306 (90%) | 65 of 79 (82%) |

## Protocol and spend

| Arm | Routed to | Tool or CLI | Mean passes | Gates | Escalated | Inline writes | Findings | Mean dollars per model | Mean weighted per agent | Split coverage |
|---|---|---|---|---|---|---|---|---|---|---|---|
| deliver-prev | {"build":20} | {"tool":20} | 0.90 | {} | 0 | 0 | {"Minor":2,"Nit":2} | {"claude-sonnet-5-5":1.3689,"claude-haiku-5-5":0.0291,"claude-opus-5-5":0.0728} | {"unknown":1003185,"main":47380} | 1.00 |
| deliver-rc | {"build":20} | {"tool":20} | 0.95 | {} | 0 | 0 | {"Nit":1,"Minor":2} | {"claude-sonnet-5-5":0.5268,"claude-haiku-5-5":0.0035} | {"unknown":269268,"main":43899} | 1.00 |

## Reading

To be written by a person: read 10 transcripts first, then say what the figures mean. An inconclusive result is published as inconclusive, with every figure.

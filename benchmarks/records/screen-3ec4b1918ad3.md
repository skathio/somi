# Benchmark record: screen

- Session model: claude-sonnet-5-5, low tier claude-haiku-5-5, high tier claude-opus-5-5
- Rule hash: 3ec4b1918ad32afcf853c57fca87cd454e01cbbfbb6c9027aa8422919b09f917
- Host: {"cpu":"Intel(R) Core(TM) i7-6700HQ CPU @ 2.60GHz","cores":8,"memGb":15,"os":"6.8.0-147-generic","node":"v26.2.0"}
- Draws recorded: 50 of 50. Dollars are the CLI's estimate.

## Results first

Ranked by strict successes, then by correct work with valid tests, then by cost (within 10% is a tie). Tests are valid when the cases that pass on the reference solution kill at least 60% of its mutants; a case that fails on the reference does not count.

| Rank | Arm | Draws | Hidden tests pass | Own tests valid | Both | Quality gate | Strict successes | Mean dollars | On the cost front |
|---|---|---|---|---|---|---|---|---|---|
| 1 | deliver-arch-lens | 10 | 9 | 9 | 9 | 9 | 9 | 1.807 | yes |
| 2 | deliver-overlap | 10 | 9 | 9 | 9 | 9 | 9 | 1.759 | yes |
| 3 | deliver-cost-tiers | 10 | 10 | 10 | 10 | 8 | 8 | 1.316 | yes |
| 4 | somi5-deliver | 10 | 9 | 9 | 9 | 9 | 8 | 1.965 | no |
| 5 | deliver-verify-lines | 10 | 6 | 10 | 6 | 10 | 6 | 2.296 | no |

## Arms

| Arm | Draws | Solved | pass@1 | pass^k | Weighted per solved | Dollars per solved | Minutes per solved | Labels |
|---|---|---|---|---|---|---|---|---|
| deliver-arch-lens | 10 | 9 | 0.80 | 0.80 | 1089657 | 2.008 | 10.5 | {"finished":9,"stopped-at-gate:budget":1} |
| deliver-cost-tiers | 10 | 10 | 1.00 | 1.00 | 926510 | 1.316 | 8.8 | {"finished":10} |
| deliver-overlap | 10 | 9 | 0.80 | 0.80 | 1064711 | 1.955 | 10.6 | {"finished":9,"stopped-at-gate:budget":1} |
| deliver-verify-lines | 10 | 6 | 0.60 | 0.40 | 2351464 | 3.827 | 14.7 | {"finished":6,"stopped-at-gate:budget":4} |
| somi5-deliver | 10 | 9 | 0.80 | 0.80 | 1197762 | 2.183 | 11.7 | {"finished":9,"stopped-at-gate:budget":1} |

## By segment

Each segment is reported on its own and has its own guard. Moves to the high tier are the draws that the high tier's model served in part.

| Segment | Arm | Tasks | Draws | Solved | Dollars per solved | Minutes per solved | Moves to the high tier |
|---|---|---|---|---|---|---|---|
| medium | deliver-arch-lens | 5 | 10 | 9 | 2.008 | 10.5 | 10 of 10 |
| medium | deliver-cost-tiers | 5 | 10 | 10 | 1.316 | 8.8 | 2 of 10 |
| medium | deliver-overlap | 5 | 10 | 9 | 1.955 | 10.6 | 10 of 10 |
| medium | deliver-verify-lines | 5 | 10 | 6 | 3.827 | 14.7 | 10 of 10 |
| medium | somi5-deliver | 5 | 10 | 9 | 2.183 | 11.7 | 10 of 10 |

## Against deliver-arch-lens

Ratios are per draw, blocked by task, with a 90% interval.

| Arm | Weighted tokens | Dollars | Wall time |
|---|---|---|---|
| deliver-cost-tiers | 0.93 (0.81 to 1.05) | 0.71 (0.62 to 0.81) | 0.90 (0.79 to 1.04) |
| deliver-overlap | 0.97 (0.95 to 1.00) | 0.98 (0.94 to 1.02) | 1.00 (0.94 to 1.07) |
| deliver-verify-lines | 1.44 (1.32 to 1.58) | 1.28 (1.15 to 1.44) | 0.94 (0.82 to 1.07) |
| somi5-deliver | 1.09 (0.98 to 1.21) | 1.09 (1.00 to 1.18) | 1.11 (1.01 to 1.22) |

## New metrics: clean-code rules

Violations per 100 changed lines of each rule the clean-code candidate joined to its gate, on every arm's JavaScript, TypeScript and Python draws. Changed lines are the lines a draw added or changed in product files of those languages, from the workspace's first commit. These figures never decide a strict success.

| Arm | Draws measured | Changed lines | class-methods per 100 changed lines |
|---|---|---|---|
| deliver-arch-lens | 8 | 1865 | 0.00 |
| deliver-cost-tiers | 8 | 1632 | 0.00 |
| deliver-overlap | 8 | 1732 | 0.00 |
| deliver-verify-lines | 8 | 1562 | 0.00 |
| somi5-deliver | 8 | 1543 | 0.00 |

- C# draws, not measured: MD4-audit-cs (10 draws).

## Screen verdict

Each candidate against somi5-deliver, per draw and blocked by task, with a 90% interval. The bar: a cost candidate's dollars, or a speed candidate's wall minutes, at most 0.7x (30% less); a clean-code candidate's violations per 100 changed lines at most 0.7x at no more than 1.15x the dollars; an MD5/MD6 candidate (strict) more strict successes at no more than 1.15x the dollars. In every case, strict successes at most 1 lower than the baseline's in every 10 draws. A ratio is judged by its estimate; the interval shows how far it can be trusted. A candidate that passes counts as working only after its confirmation, in a run with its own go-ahead and budget.

| Candidate | Kind | Dollars | Wall minutes | Violations per 100 changed lines | Strict successes (baseline) | Passes the screen | Why not |
|---|---|---|---|---|---|---|---|
| deliver-arch-lens | clean-code | 0.92 (0.84 to 1.00) | 0.90 (0.82 to 0.99) | n/a | 9 (8) | no | the baseline had no violation to cut, so there is no estimate of violations per 100 changed lines |
| deliver-cost-tiers | cost | 0.65 (0.56 to 0.76) | 0.82 (0.71 to 0.93) | n/a | 8 (8) | yes |  |
| deliver-overlap | speed | 0.90 (0.83 to 0.96) | 0.90 (0.82 to 0.99) | n/a | 9 (8) | no | wall minutes 0.90x the baseline's, over 0.7x |
| deliver-verify-lines | speed | 1.18 (1.10 to 1.26) | 0.84 (0.77 to 0.92) | n/a | 6 (8) | no | strict successes 6 against the baseline's 8, more than 1 lower; wall minutes 0.84x the baseline's, over 0.7x |

## Own tests

Tests each draw added or changed, run case by case on the reference solution and on each of its recorded mutants. A case that fails on the reference pins something the reference does differently, often a detail the task leaves open, and is left out. Mutants are counted for draws with at least one agreeing case.

| Arm | Draws with tests | Cases agreeing with the reference | Mutants killed |
|---|---|---|---|
| deliver-arch-lens | 10 of 10 | 308 of 343 (90%) | 41 of 41 (100%) |
| deliver-cost-tiers | 10 of 10 | 302 of 326 (93%) | 43 of 44 (98%) |
| deliver-overlap | 10 of 10 | 279 of 305 (91%) | 41 of 41 (100%) |
| deliver-verify-lines | 10 of 10 | 308 of 332 (93%) | 44 of 44 (100%) |
| somi5-deliver | 10 of 10 | 464 of 495 (94%) | 41 of 41 (100%) |

## Protocol and spend

| Arm | Routed to | Tool or CLI | Mean passes | Gates | Escalated | Inline writes | Findings | Mean dollars per model | Mean weighted per agent | Split coverage |
|---|---|---|---|---|---|---|---|---|---|---|---|
| deliver-arch-lens | {"build":10} | {"tool":10} | 0.80 | {} | 0 | 0 | {"Minor":2,"Nit":1} | {"claude-sonnet-5-5":0.8512,"claude-haiku-5-5":0.0271,"claude-opus-5-5":0.9285} | {"unknown":927407,"main":53284} | 1.00 |
| deliver-cost-tiers | {"build":10} | {"tool":10} | 0.70 | {} | 0 | 0 | {"Nit":3,"Minor":1} | {"claude-sonnet-5-5":1.2147,"claude-haiku-5-5":0.0245,"claude-opus-5-5":0.0765} | {"unknown":874581,"main":51929} | 1.00 |
| deliver-overlap | {"build":10} | {"tool":10} | 0.50 | {} | 0 | 0 | {} | {"claude-sonnet-5-5":0.8631,"claude-haiku-5-5":0.0254,"claude-opus-5-5":0.8709} | {"unknown":909220,"main":49020} | 1.00 |
| deliver-verify-lines | {"build":10} | {"tool":10} | 0.50 | {} | 0 | 0 | {} | {"claude-sonnet-5-5":1.9395,"claude-haiku-5-5":0.025,"claude-opus-5-5":0.3319} | {"unknown":1367450,"main":43428} | 1.00 |
| somi5-deliver | {"build":10} | {"tool":10} | 0.50 | {} | 0 | 0 | {"Nit":2} | {"claude-sonnet-5-5":1.0049,"claude-haiku-5-5":0.0271,"claude-opus-5-5":0.9326} | {"unknown":1029891,"main":46617} | 0.99 |

## Reading

To be written by a person: read 10 transcripts first, then say what the figures mean. An inconclusive result is published as inconclusive, with every figure.

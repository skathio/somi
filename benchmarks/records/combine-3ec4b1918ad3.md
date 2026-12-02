# Benchmark record: combine

- Session model: claude-sonnet-5-5, low tier claude-haiku-5-5, high tier claude-opus-5-5
- Rule hash: 3ec4b1918ad32afcf853c57fca87cd454e01cbbfbb6c9027aa8422919b09f917
- Host: {"cpu":"Intel(R) Core(TM) i7-6700HQ CPU @ 2.60GHz","cores":8,"memGb":15,"os":"6.8.0-147-generic","node":"v26.2.0"}
- Draws recorded: 40 of 40. Dollars are the CLI's estimate.

## Results first

Ranked by strict successes, then by correct work with valid tests, then by cost (within 10% is a tie). Tests are valid when the cases that pass on the reference solution kill at least 60% of its mutants; a case that fails on the reference does not count.

| Rank | Arm | Draws | Hidden tests pass | Own tests valid | Both | Quality gate | Strict successes | Mean dollars | On the cost front |
|---|---|---|---|---|---|---|---|---|---|
| 1 | deliver-combined | 20 | 20 | 19 | 19 | 20 | 19 | 1.291 | yes |
| 2 | somi5-deliver | 20 | 19 | 18 | 17 | 19 | 17 | 1.760 | no |

## Arms

| Arm | Draws | Solved | pass@1 | pass^k | Weighted per solved | Dollars per solved | Minutes per solved | Labels |
|---|---|---|---|---|---|---|---|---|
| deliver-combined | 20 | 20 | 1.00 | 1.00 | 923387 | 1.291 | 8.4 | {"finished":20} |
| somi5-deliver | 20 | 19 | 1.00 | 0.80 | 1005557 | 1.853 | 9.8 | {"finished":20} |

## By segment

Each segment is reported on its own and has its own guard. Moves to the high tier are the draws that the high tier's model served in part.

| Segment | Arm | Tasks | Draws | Solved | Dollars per solved | Minutes per solved | Moves to the high tier |
|---|---|---|---|---|---|---|---|
| medium | deliver-combined | 5 | 20 | 20 | 1.291 | 8.4 | 4 of 20 |
| medium | somi5-deliver | 5 | 20 | 19 | 1.853 | 9.8 | 20 of 20 |

## Against somi5-deliver

Ratios are per draw, blocked by task, with a 90% interval.

| Arm | Weighted tokens | Dollars | Wall time |
|---|---|---|---|
| deliver-combined | 0.94 (0.83 to 1.08) | 0.71 (0.59 to 0.84) | 0.87 (0.74 to 1.02) |

## New metrics: clean-code rules

Violations per 100 changed lines of each rule the clean-code candidate joined to its gate, on every arm's JavaScript, TypeScript and Python draws. Changed lines are the lines a draw added or changed in product files of those languages, from the workspace's first commit. These figures never decide a strict success.

| Arm | Draws measured | Changed lines | class-methods per 100 changed lines |
|---|---|---|---|
| deliver-combined | 16 | 2977 | 0.00 |
| somi5-deliver | 16 | 3530 | 0.00 |

- C# draws, not measured: MD4-audit-cs (8 draws).

## Combined verdict

Each candidate against somi5-deliver, per draw and blocked by task, with a 90% interval. The bar: a cost candidate's dollars, or a speed candidate's wall minutes, at most 0.8x (20% less); a clean-code candidate's violations per 100 changed lines at most 0.8x at no more than 1.15x the dollars; an MD5/MD6 candidate (strict) more strict successes at no more than 1.15x the dollars. In every case, strict successes at most 1 lower than the baseline's in every 10 draws. A ratio is judged by its estimate; the interval shows how far it can be trusted. The combined arm stacks the chosen improvements; it is judged as a cost candidate.

| Candidate | Kind | Dollars | Wall minutes | Violations per 100 changed lines | Strict successes (baseline) | Clears the bar | Why not |
|---|---|---|---|---|---|---|---|
| deliver-combined | cost | 0.71 (0.59 to 0.84) | 0.87 (0.74 to 1.02) | n/a | 19 (17) | yes |  |

## Own tests

Tests each draw added or changed, run case by case on the reference solution and on each of its recorded mutants. A case that fails on the reference pins something the reference does differently, often a detail the task leaves open, and is left out. Mutants are counted for draws with at least one agreeing case.

| Arm | Draws with tests | Cases agreeing with the reference | Mutants killed |
|---|---|---|---|
| deliver-combined | 20 of 20 | 560 of 604 (93%) | 85 of 85 (100%) |
| somi5-deliver | 20 of 20 | 618 of 674 (92%) | 82 of 82 (100%) |

## Protocol and spend

| Arm | Routed to | Tool or CLI | Mean passes | Gates | Escalated | Inline writes | Findings | Mean dollars per model | Mean weighted per agent | Split coverage |
|---|---|---|---|---|---|---|---|---|---|---|---|
| deliver-combined | {"build":20} | {"tool":20} | 0.60 | {} | 0 | 0 | {"Minor":5,"Nit":6} | {"claude-sonnet-5-5":1.1857,"claude-haiku-5-5":0.0263,"claude-opus-5-5":0.0791} | {"unknown":866427,"main":53266,"somi:somi-security-reviewer":3694} | 1.00 |
| somi5-deliver | {"build":20} | {"tool":20} | 0.65 | {} | 0 | 1 | {"Minor":3,"Nit":3} | {"claude-sonnet-5-5":0.8454,"claude-haiku-5-5":0.0256,"claude-opus-5-5":0.8894} | {"unknown":903741,"main":51538} | 1.00 |

## Reading

To be written by a person: read 10 transcripts first, then say what the figures mean. An inconclusive result is published as inconclusive, with every figure.

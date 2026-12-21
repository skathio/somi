# Benchmark record: upgrade

- Session model: claude-sonnet-5-5, low tier claude-haiku-5-5, high tier claude-opus-5-5
- Rule hash: 3ec4b1918ad32afcf853c57fca87cd454e01cbbfbb6c9027aa8422919b09f917
- Host: {"cpu":"Intel(R) Core(TM) i7-6700HQ CPU @ 2.60GHz","cores":8,"memGb":15,"os":"6.8.0-151-generic","node":"v26.2.0"}
- Draws recorded: 36 of 36. Dollars are the CLI's estimate.

## Results first

Ranked by strict successes, then by correct work with valid tests, then by cost (within 10% is a tie). Tests are valid when the cases that pass on the reference solution kill at least 60% of its mutants; a case that fails on the reference does not count.

| Rank | Arm | Draws | Hidden tests pass | Own tests valid | Both | Quality gate | Strict successes | Mean dollars | On the cost front |
|---|---|---|---|---|---|---|---|---|---|
| 1 | deliver-prev | 18 | 12 | 15 | 10 | 18 | 10 | 0.979 | yes |
| 2 | deliver-rc | 18 | 10 | 7 | 7 | 17 | 6 | 0.390 | yes |

## Arms

| Arm | Draws | Solved | pass@1 | pass^k | Weighted per solved | Dollars per solved | Minutes per solved | Labels |
|---|---|---|---|---|---|---|---|---|
| deliver-prev | 18 | 12 | 0.67 | 0.67 | 952509 | 1.468 | 8.1 | {"finished":18} |
| deliver-rc | 18 | 10 | 0.50 | 0.50 | 382957 | 0.701 | 3.2 | {"finished":18} |

## By segment

Each segment is reported on its own and has its own guard. Moves to the high tier are the draws that the high tier's model served in part.

| Segment | Arm | Tasks | Draws | Solved | Dollars per solved | Minutes per solved | Moves to the high tier |
|---|---|---|---|---|---|---|---|
| small | deliver-prev | 6 | 18 | 12 | 1.468 | 8.1 | 12 of 18 |
| small | deliver-rc | 6 | 18 | 10 | 0.701 | 3.2 | 4 of 18 |

## Against deliver-prev

Ratios are per draw, blocked by task, with a 90% interval.

| Arm | Weighted tokens | Dollars | Wall time |
|---|---|---|---|
| deliver-rc | 0.33 (0.30 to 0.36) | 0.38 (0.33 to 0.44) | 0.31 (0.26 to 0.37) |

## Deliver results

Each draw's final workflow result, read from its kept .output file, or from the task notification when that arrived whole. Needs-attention only from trace.open: the run stopped on an unmet request line with every other check clean.

| Arm | Draws with a result | Done | Needs-attention | Needs-attention only from trace.open | Lines left open | Draws where close-open closed lines | Draws where the gate skipped |
|---|---|---|---|---|---|---|---|
| deliver-prev | 18 of 18 | 14 | 4 | 0 | 0 | 0 | 0 |
| deliver-rc | 0 of 18 | 0 | 0 | 0 | 0 | 0 | 0 |

| Arm | Draws with notes or declined read | Trace notes | Declined, contradicts the request | Declined, needs a decision | Declined, out of scope | Declined, other reason |
|---|---|---|---|---|---|---|
| deliver-prev | 18 | 90 | 3 | 3 | 2 | 0 |

## New metrics: clean-code rules

Violations per 100 changed lines of each rule the clean-code candidate joined to its gate, on every arm's JavaScript, TypeScript and Python draws. Changed lines are the lines a draw added or changed in product files of those languages, from the workspace's first commit. These figures never decide a strict success.

| Arm | Draws measured | Changed lines | class-methods per 100 changed lines |
|---|---|---|---|
| deliver-prev | 18 | 1620 | 0.00 |
| deliver-rc | 18 | 1261 | 0.00 |

## Upgrade verdict

deliver-rc against deliver-prev, both sending /somi:somi-deliver on the registered security tasks. Strict success is scored with the frozen gate at the pin, and the hidden tests carry each task's security cases. The bar, set by the maintainer before any result: no fewer strict successes than the previous release. Dollars and wall minutes are shown and decide nothing.

| Candidate | Dollars | Wall minutes | Strict successes (previous) | Clears the bar | Why not |
|---|---|---|---|---|---|
| deliver-rc | 0.38 (0.33 to 0.44) | 0.31 (0.26 to 0.37) | 6 (10) | no | strict successes 6 against the baseline's 10, more than 0 lower |

## Own tests

Tests each draw added or changed, run case by case on the reference solution and on each of its recorded mutants. A case that fails on the reference pins something the reference does differently, often a detail the task leaves open, and is left out. Mutants are counted for draws with at least one agreeing case.

| Arm | Draws with tests | Cases agreeing with the reference | Mutants killed |
|---|---|---|---|
| deliver-prev | 18 of 18 | 306 of 434 (71%) | 182 of 237 (77%) |
| deliver-rc | 18 of 18 | 118 of 193 (61%) | 87 of 156 (56%) |

## Protocol and spend

| Arm | Routed to | Tool or CLI | Mean passes | Gates | Escalated | Inline writes | Findings | Mean dollars per model | Mean weighted per agent | Split coverage |
|---|---|---|---|---|---|---|---|---|---|---|---|
| deliver-prev | {"build":18} | {"tool":18} | 1.00 | {} | 0 | 0 | {"Minor":20,"Nit":11,"Major":1} | {"claude-sonnet-5-5":0.7687,"claude-haiku-5-5":0.0183,"claude-opus-5-5":0.1917} | {"unknown":589390,"main":45616} | 1.00 |
| deliver-rc | {"build":18} | {"tool":18} | 1.06 | {} | 0 | 0 | {"Major":1,"Minor":10,"Nit":7} | {"claude-sonnet-5-5":0.3167,"claude-haiku-5-5":0.0032,"claude-opus-5-5":0.0697} | {"unknown":166604,"main":43397,"somi:somi-security-reviewer":2753} | 1.00 |

## Reading

To be written by a person: read 10 transcripts first, then say what the figures mean. An inconclusive result is published as inconclusive, with every figure.

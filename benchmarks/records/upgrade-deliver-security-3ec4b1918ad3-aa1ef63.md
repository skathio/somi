# Benchmark record: upgrade

- Session model: claude-sonnet-5-5, low tier claude-haiku-5-5, high tier claude-opus-5-5
- Rule hash: 3ec4b1918ad32afcf853c57fca87cd454e01cbbfbb6c9027aa8422919b09f917
- Host: {"cpu":"Intel(R) Core(TM) i7-6700HQ CPU @ 2.60GHz","cores":8,"memGb":15,"os":"6.8.0-151-generic","node":"v26.2.0"}
- Draws recorded: 36 of 36. Dollars are the CLI's estimate.

## Fixes chosen after results

The candidate's fixes were chosen after seeing this benchmark's results on some of the same tasks, so this result is weaker evidence than a first run: it can show that the known failures are fixed, and says less about work the fixes were not chosen on.

| Earlier recording | Its candidate | Tasks shared with this run |
|---|---|---|
| upgrade-deliver-security-4d6914d | somi-4d6914d | 6 |
| upgrade-deliver-security-e53e0c6 | somi-e53e0c6 | 6 |

## Scoring

The scoring was changed after results. Earlier runs of the 6.0 candidates scored strict success with the frozen 5.9 gate at the pin, and the candidates failed it mostly on code the 6.0 audit allows on purpose. On 2026-12-20 the maintainer changed it, for both arms alike, to the frozen gate minus the rules that audit removed or relaxed. The bar's numbers did not change. Dropped are: findings of the rules the audit removed or made advice; params of 5 or fewer in a product function, and any in a test; lines of a function that was already there and grew by 40 or fewer; and a clone where the lines the draw added are at most a tenth of the copied region on both sides. It is decided from the frozen gate's findings and the diff, never by a candidate's gate.

Three of the audit's fixes cannot be read from a finding, so they are not applied and can still fail either arm: a moved file is read as all new code, code in a test folder the frozen gate does not know as one (such as `testing/` or `tests/data/`) is scored as product code, and a new file that joins an import loop already there counts as a new loop.

| Arm | Draws | Gate passes, as scored | Strict successes, as scored | Gate passes, original frozen gate | Strict successes, original frozen gate |
|---|---|---|---|---|---|
| deliver-prev | 18 | 18 | 7 | 18 | 7 |
| deliver-rc | 18 | 18 | 9 | 17 | 9 |

## Results first

Ranked by strict successes, then by correct work with valid tests, then by cost (within 10% is a tie). Tests are valid when the cases that pass on the reference solution kill at least 60% of its mutants; a case that fails on the reference does not count.

| Rank | Arm | Draws | Hidden tests pass | Own tests valid | Both | Quality gate | Strict successes | Mean dollars | On the cost front |
|---|---|---|---|---|---|---|---|---|---|
| 1 | deliver-rc | 18 | 9 | 16 | 9 | 18 | 9 | 0.480 | yes |
| 2 | deliver-prev | 18 | 13 | 11 | 7 | 18 | 7 | 1.074 | no |

## Arms

| Arm | Draws | Solved | pass@1 | pass^k | Weighted per solved | Dollars per solved | Minutes per solved | Labels |
|---|---|---|---|---|---|---|---|---|
| deliver-prev | 18 | 13 | 0.83 | 0.67 | 935271 | 1.487 | 7.9 | {"finished":18} |
| deliver-rc | 18 | 9 | 0.50 | 0.50 | 568243 | 0.961 | 4.6 | {"finished":18} |

## By segment

Each segment is reported on its own and has its own guard. Moves to the high tier are the draws that the high tier's model served in part.

| Segment | Arm | Tasks | Draws | Solved | Dollars per solved | Minutes per solved | Moves to the high tier |
|---|---|---|---|---|---|---|---|
| small | deliver-prev | 6 | 18 | 13 | 1.487 | 7.9 | 12 of 18 |
| small | deliver-rc | 6 | 18 | 9 | 0.961 | 4.6 | 4 of 18 |

## Against deliver-prev

Ratios are per draw, blocked by task, with a 90% interval.

| Arm | Weighted tokens | Dollars | Wall time |
|---|---|---|---|
| deliver-rc | 0.42 (0.36 to 0.50) | 0.46 (0.37 to 0.57) | 0.40 (0.33 to 0.48) |

## Deliver results

Each draw's final workflow result, read from its kept .output file, or from the task notification when that arrived whole. Needs-attention only from trace.open: the run stopped on an unmet request line with every other check clean.

| Arm | Draws with a result | Done | Needs-attention | Needs-attention only from trace.open | Lines left open | Draws where close-open closed lines | Draws where the gate skipped |
|---|---|---|---|---|---|---|---|
| deliver-prev | 18 of 18 | 14 | 4 | 0 | 0 | 0 | 0 |
| deliver-rc | 18 of 18 | 17 | 1 | 0 | 0 | 0 | 0 |

| Arm | Draws with notes or declined read | Trace notes | Declined, contradicts the request | Declined, needs a decision | Declined, out of scope | Declined, other reason |
|---|---|---|---|---|---|---|
| deliver-prev | 18 | 92 | 3 | 2 | 0 | 0 |
| deliver-rc | 0 | 0 | 0 | 0 | 0 | 0 |

## New metrics: clean-code rules

Violations per 100 changed lines of each rule the clean-code candidate joined to its gate, on every arm's JavaScript, TypeScript and Python draws. Changed lines are the lines a draw added or changed in product files of those languages, from the workspace's first commit. These figures never decide a strict success.

| Arm | Draws measured | Changed lines | class-methods per 100 changed lines |
|---|---|---|---|
| deliver-prev | 18 | 1703 | 0.00 |
| deliver-rc | 18 | 1216 | 0.00 |

## Upgrade verdict

deliver-rc against deliver-prev, both sending /somi:somi-deliver on the registered security tasks. Strict success is scored with the frozen gate at the pin minus the rules the 6.0 audit removed or relaxed, a scoring changed after earlier results (see Scoring), and the hidden tests carry each task's security cases. The bar, set by the maintainer before any result: no fewer strict successes than the previous release. Dollars and wall minutes are shown and decide nothing.

| Candidate | Dollars | Wall minutes | Strict successes (previous) | Clears the bar | Why not |
|---|---|---|---|---|---|
| deliver-rc | 0.46 (0.37 to 0.57) | 0.40 (0.33 to 0.48) | 9 (7) | yes |  |

## Own tests

Tests each draw added or changed, run case by case on the reference solution and on each of its recorded mutants. A case that fails on the reference pins something the reference does differently, often a detail the task leaves open, and is left out. Mutants are counted for draws with at least one agreeing case.

| Arm | Draws with tests | Cases agreeing with the reference | Mutants killed |
|---|---|---|---|
| deliver-prev | 18 of 18 | 231 of 376 (61%) | 151 of 210 (72%) |
| deliver-rc | 18 of 18 | 340 of 423 (80%) | 195 of 237 (82%) |

## Protocol and spend

| Arm | Routed to | Tool or CLI | Mean passes | Gates | Escalated | Inline writes | Findings | Mean dollars per model | Mean weighted per agent | Split coverage |
|---|---|---|---|---|---|---|---|---|---|---|---|
| deliver-prev | {"build":18} | {"tool":18} | 1.06 | {} | 0 | 0 | {"Minor":23,"Nit":11,"Major":1} | {"claude-sonnet-5-5":0.7983,"claude-haiku-5-5":0.0191,"claude-opus-5-5":0.2568} | {"unknown":626510,"main":47984,"somi:somi-security-reviewer":979} | 1.00 |
| deliver-rc | {"build":18} | {"tool":18} | 1.00 | {} | 0 | 1 | {"Minor":9,"Nit":8} | {"claude-sonnet-5-5":0.4465,"claude-haiku-5-5":0.0045,"claude-opus-5-5":0.0294} | {"unknown":241203,"main":40831,"somi:somi-security-reviewer":2087} | 1.00 |

## Reading

To be written by a person: read 10 transcripts first, then say what the figures mean. An inconclusive result is published as inconclusive, with every figure.

# Benchmark record: upgrade

- Session model: claude-sonnet-5-5, low tier claude-haiku-5-5, high tier claude-opus-5-5
- Rule hash: 3ec4b1918ad32afcf853c57fca87cd454e01cbbfbb6c9027aa8422919b09f917
- Host: {"cpu":"Intel(R) Core(TM) i7-6700HQ CPU @ 2.60GHz","cores":8,"memGb":15,"os":"6.8.0-151-generic","node":"v26.2.0"}
- Draws recorded: 40 of 40. Dollars are the CLI's estimate.

## Fixes chosen after results

The candidate's fixes were chosen after seeing this benchmark's results on some of the same tasks, so this result is weaker evidence than a first run: it can show that the known failures are fixed, and says less about work the fixes were not chosen on.

| Earlier recording | Its candidate | Tasks shared with this run |
|---|---|---|
| upgrade-deliver-lean-4d6914d | somi-4d6914d | 5 |
| upgrade-deliver-lean-e53e0c6 | somi-e53e0c6 | 5 |

## Scoring

The scoring was changed after results. Earlier runs of the 6.0 candidates scored strict success with the frozen 5.9 gate at the pin, and the candidates failed it mostly on code the 6.0 audit allows on purpose. On 2026-12-20 the maintainer changed it, for both arms alike, to the frozen gate minus the rules that audit removed or relaxed. The bar's numbers did not change. Dropped are: findings of the rules the audit removed or made advice; params of 5 or fewer in a product function, and any in a test; lines of a function that was already there and grew by 40 or fewer; and a clone where the lines the draw added are at most a tenth of the copied region on both sides. It is decided from the frozen gate's findings and the diff, never by a candidate's gate.

Three of the audit's fixes cannot be read from a finding, so they are not applied and can still fail either arm: a moved file is read as all new code, code in a test folder the frozen gate does not know as one (such as `testing/` or `tests/data/`) is scored as product code, and a new file that joins an import loop already there counts as a new loop.

| Arm | Draws | Gate passes, as scored | Strict successes, as scored | Gate passes, original frozen gate | Strict successes, original frozen gate |
|---|---|---|---|---|---|
| deliver-prev | 20 | 20 | 19 | 20 | 19 |
| deliver-rc | 20 | 18 | 17 | 2 | 2 |

## Results first

Ranked by strict successes, then by correct work with valid tests, then by cost (within 10% is a tie). Tests are valid when the cases that pass on the reference solution kill at least 60% of its mutants; a case that fails on the reference does not count.

| Rank | Arm | Draws | Hidden tests pass | Own tests valid | Both | Quality gate | Strict successes | Mean dollars | On the cost front |
|---|---|---|---|---|---|---|---|---|---|
| 1 | deliver-prev | 20 | 19 | 20 | 19 | 20 | 19 | 1.397 | yes |
| 2 | deliver-rc | 20 | 20 | 19 | 19 | 18 | 17 | 0.783 | yes |

## Arms

| Arm | Draws | Solved | pass@1 | pass^k | Weighted per solved | Dollars per solved | Minutes per solved | Labels |
|---|---|---|---|---|---|---|---|---|
| deliver-prev | 20 | 19 | n/a | n/a | 1037117 | 1.471 | 9.3 | {"finished":19,"stopped-at-gate:budget":1} |
| deliver-rc | 20 | 20 | n/a | n/a | 453008 | 0.783 | 4.5 | {"finished":20} |

## By segment

Each segment is reported on its own and has its own guard. Moves to the high tier are the draws that the high tier's model served in part.

| Segment | Arm | Tasks | Draws | Solved | Dollars per solved | Minutes per solved | Moves to the high tier |
|---|---|---|---|---|---|---|---|
| medium | deliver-prev | 5 | 20 | 19 | 1.471 | 9.3 | 5 of 20 |
| medium | deliver-rc | 5 | 20 | 20 | 0.783 | 4.5 | 0 of 20 |

## Against deliver-prev

Ratios are per draw, blocked by task, with a 90% interval.

| Arm | Weighted tokens | Dollars | Wall time |
|---|---|---|---|
| deliver-rc | 0.45 (0.39 to 0.52) | 0.56 (0.50 to 0.62) | 0.46 (0.36 to 0.59) |

## Deliver results

Each draw's final workflow result, read from its kept .output file, or from the task notification when that arrived whole. Needs-attention only from trace.open: the run stopped on an unmet request line with every other check clean.

| Arm | Draws with a result | Done | Needs-attention | Needs-attention only from trace.open | Lines left open | Draws where close-open closed lines | Draws where the gate skipped |
|---|---|---|---|---|---|---|---|
| deliver-prev | 20 of 20 | 17 | 3 | 0 | 0 | 0 | 0 |
| deliver-rc | 20 of 20 | 18 | 2 | 0 | 0 | 0 | 0 |

| Arm | Draws with notes or declined read | Trace notes | Declined, contradicts the request | Declined, needs a decision | Declined, out of scope | Declined, other reason |
|---|---|---|---|---|---|---|
| deliver-prev | 20 | 125 | 0 | 2 | 1 | 0 |
| deliver-rc | 0 | 0 | 0 | 0 | 0 | 0 |

## New metrics: clean-code rules

Violations per 100 changed lines of each rule the clean-code candidate joined to its gate, on every arm's JavaScript, TypeScript and Python draws. Changed lines are the lines a draw added or changed in product files of those languages, from the workspace's first commit. These figures never decide a strict success.

| Arm | Draws measured | Changed lines | class-methods per 100 changed lines |
|---|---|---|---|
| deliver-prev | 16 | 3283 | 0.00 |
| deliver-rc | 16 | 3114 | 0.00 |

- C# draws, not measured: MD4-audit-cs (8 draws).

## Upgrade verdict

deliver-rc against deliver-prev, both sending /somi:somi-deliver on the medium tasks, per draw and blocked by task, with a 90% interval. Strict success is scored with the frozen gate at the pin minus the rules the 6.0 audit removed or relaxed, a scoring changed after earlier results (see Scoring). The bar, set by the maintainer before any result: dollars at most 0.5x, wall minutes at most 0.5x, and strict successes at most 1 lower in every 10 draws of the previous release.

| Candidate | Dollars | Wall minutes | Strict successes (previous) | Clears the bar | Why not |
|---|---|---|---|---|---|
| deliver-rc | 0.56 (0.50 to 0.62) | 0.46 (0.36 to 0.59) | 17 (19) | no | dollars 0.56x the baseline's, over 0.5x |

## Size and disguised code

What each arm wrote, by the candidate's own gate on each draw's work: product and test lines added in any language the gate parses, test files created, and disguise findings (disguised-condition and single-item-chain), which read JavaScript and TypeScript only. Failing findings and advice are per 100 product lines; the test-size checks are advice. This verdict is reported beside the release verdict and does not decide it. The bar, set by the maintainer before any result: strict successes at most 1 lower in every 10 draws of the previous release, test lines per product line at most 0.8x the previous release's (pooled per arm, with a leave-one-task-out 90% interval), 0 disguise findings in the candidate's work, and dollars at most 1.0x.

| Arm | Draws scored | Mean product lines | Mean test lines | Test lines per product line | Mean new test files | Disguise findings | Failing per 100 | Advice per 100 | Mean wall minutes |
|---|---|---|---|---|---|---|---|---|---|
| deliver-prev | 20 | 206.6 | 403.1 | 1.95 | 1.9 | 0 | 0.00 | 0.15 | 8.8 |
| deliver-rc | 20 | 196.7 | 417.8 | 2.12 | 1.4 | 0 | 0.13 | 0.05 | 4.5 |

| Candidate | Test lines per product line | Disguise findings (previous) | Dollars | Strict successes (previous) | Clears the bar | Why not |
|---|---|---|---|---|---|---|
| deliver-rc | 1.09 (0.99 to 1.19) | 0 (0) | 0.56 (0.50 to 0.62) | 17 (19) | no | test lines per product line 1.09x the baseline's, over 0.8x |

Rule tests and mutants: the rule-test lines each arm wrote before the build, in draws where every milestone's rule file was read, and the reference's mutants that each arm's own tests killed, pooled over its draws.

| Arm | Draws with all rule files | Partial, some rule files unnamed | No rule file named | Mean rule-test lines | Mutants killed |
|---|---|---|---|---|---|
| deliver-prev | 19 | 0 | 1 | 373.2 | 87 of 88 (0.99) |
| deliver-rc | 0 | 0 | 20 | n/a | 84 of 85 (0.99) |

| Rule | deliver-prev | deliver-rc |
|---|---|---|
| unused-export | 6 | 2 |
| clone | 0 | 5 |

## Own tests

Tests each draw added or changed, run case by case on the reference solution and on each of its recorded mutants. A case that fails on the reference pins something the reference does differently, often a detail the task leaves open, and is left out. Mutants are counted for draws with at least one agreeing case.

| Arm | Draws with tests | Cases agreeing with the reference | Mutants killed |
|---|---|---|---|
| deliver-prev | 20 of 20 | 715 of 754 (95%) | 87 of 88 (99%) |
| deliver-rc | 20 of 20 | 692 of 735 (94%) | 84 of 85 (99%) |

## Protocol and spend

| Arm | Routed to | Tool or CLI | Mean passes | Gates | Escalated | Inline writes | Findings | Mean dollars per model | Mean weighted per agent | Split coverage |
|---|---|---|---|---|---|---|---|---|---|---|---|
| deliver-prev | {"build":20} | {"tool":20} | 0.90 | {} | 0 | 0 | {"Minor":5,"Nit":2} | {"claude-sonnet-5-5":1.2818,"claude-haiku-5-5":0.0271,"claude-opus-5-5":0.0884} | {"unknown":938898,"main":46363} | 1.00 |
| deliver-rc | {"build":20} | {"tool":20} | 0.95 | {} | 0 | 0 | {"Nit":1} | {"claude-sonnet-5-5":0.7786,"claude-haiku-5-5":0.004} | {"unknown":400609,"main":50174,"somi:somi-reviewer":2225} | 1.00 |

## Reading

To be written by a person: read 10 transcripts first, then say what the figures mean. An inconclusive result is published as inconclusive, with every figure.

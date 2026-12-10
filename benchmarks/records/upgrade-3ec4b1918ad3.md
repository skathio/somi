# Benchmark record: upgrade

- Session model: claude-sonnet-5-5, low tier claude-haiku-5-5, high tier claude-opus-5-5
- Rule hash: 3ec4b1918ad32afcf853c57fca87cd454e01cbbfbb6c9027aa8422919b09f917
- Host: {"cpu":"Intel(R) Core(TM) i7-6700HQ CPU @ 2.60GHz","cores":8,"memGb":15,"os":"6.8.0-151-generic","node":"v26.2.0"}
- Draws recorded: 116 of 116. Dollars are the CLI's estimate.

## Results first

Ranked by strict successes, then by correct work with valid tests, then by cost (within 10% is a tie). Tests are valid when the cases that pass on the reference solution kill at least 60% of its mutants; a case that fails on the reference does not count.

| Rank | Arm | Draws | Hidden tests pass | Own tests valid | Both | Quality gate | Strict successes | Mean dollars | On the cost front |
|---|---|---|---|---|---|---|---|---|---|
| 1 | somi-rc | 58 | 54 | 40 | 39 | 53 | 38 | 0.223 | yes |
| 2 | somi-prev | 58 | 54 | 36 | 35 | 57 | 34 | 0.210 | yes |

## Arms

| Arm | Draws | Solved | pass@1 | pass^k | Weighted per solved | Dollars per solved | Minutes per solved | Labels |
|---|---|---|---|---|---|---|---|---|
| somi-prev | 58 | 54 | 0.95 | 0.90 | 99992 | 0.225 | 1.1 | {"finished":58} |
| somi-rc | 58 | 54 | 1.00 | 0.86 | 103830 | 0.240 | 1.1 | {"finished":57,"stopped-at-gate:open-blocking":1} |

## By segment

Each segment is reported on its own and has its own guard. Moves to the high tier are the draws that the high tier's model served in part.

| Segment | Arm | Tasks | Draws | Solved | Dollars per solved | Minutes per solved | Moves to the high tier |
|---|---|---|---|---|---|---|---|
| small | somi-prev | 16 | 48 | 44 | 0.200 | 0.9 | 22 of 48 |
| small | somi-rc | 16 | 48 | 44 | 0.215 | 0.9 | 21 of 48 |
| medium | somi-prev | 5 | 10 | 10 | 0.335 | 1.7 | 1 of 10 |
| medium | somi-rc | 5 | 10 | 10 | 0.350 | 1.7 | 1 of 10 |

## Against somi-prev

Ratios are per draw, blocked by task, with a 90% interval.

| Arm | Weighted tokens | Dollars | Wall time |
|---|---|---|---|
| somi-rc | 1.03 (0.94 to 1.11) | 1.05 (0.97 to 1.14) | 0.98 (0.91 to 1.05) |

## New metrics: clean-code rules

Violations per 100 changed lines of each rule the clean-code candidate joined to its gate, on every arm's JavaScript, TypeScript and Python draws. Changed lines are the lines a draw added or changed in product files of those languages, from the workspace's first commit. These figures never decide a strict success.

| Arm | Draws measured | Changed lines | class-methods per 100 changed lines |
|---|---|---|---|
| somi-prev | 56 | 3812 | 0.00 |
| somi-rc | 56 | 4054 | 0.00 |

- C# draws, not measured: MD4-audit-cs (4 draws).

## Upgrade verdict

somi-rc against somi-prev, both on the plain flow, per draw and blocked by task, with a 90% interval. Findings are those of the candidate's own gate on each draw's work, per 100 changed product lines, in both arms alike; strict success is scored with the frozen gate at the pin. The bar, fixed before any result: dollars at most 1.5x, findings (failing and advice together) at most 0.8x, and strict successes at most 1 lower in every 10 draws of the previous release.

| Candidate | Dollars | Wall minutes | Findings per 100 changed lines | Failing | Advice | Strict successes (previous) | Clears the bar | Why not |
|---|---|---|---|---|---|---|---|---|
| somi-rc | 1.05 (0.97 to 1.14) | 0.98 (0.91 to 1.05) | 1.36 (1.07 to 1.73) | 4.20 (0.94 to 18.75) | 1.20 (0.96 to 1.51) | 38 (34) | no | findings per 100 changed lines 1.36x the baseline's, over 0.8x |

| Rule | somi-prev | somi-rc |
|---|---|---|
| test-without-assertion | 25 | 48 |
| unused-export | 19 | 32 |
| scoped-short-name | 22 | 18 |
| single-use-indirection | 16 | 17 |
| condition-complexity | 11 | 10 |
| clone | 0 | 18 |
| pass-through | 3 | 5 |
| export-growth | 2 | 4 |
| io-import-added | 3 | 3 |
| nested-ternary | 4 | 2 |
| class-cohesion | 3 | 2 |
| speculative-interface | 2 | 3 |
| empty-function | 2 | 2 |
| unsafe-cast | 0 | 4 |
| sleep-in-test | 2 | 0 |
| cognitive | 0 | 1 |
| depth | 0 | 1 |
| unanalyzed | 1 | 0 |
| unused-import | 1 | 0 |
| unused-interface-surface | 1 | 0 |

## Own tests

Tests each draw added or changed, run case by case on the reference solution and on each of its recorded mutants. A case that fails on the reference pins something the reference does differently, often a detail the task leaves open, and is left out. Mutants are counted for draws with at least one agreeing case.

| Arm | Draws with tests | Cases agreeing with the reference | Mutants killed |
|---|---|---|---|
| somi-prev | 58 of 58 | 299 of 392 (76%) | 217 of 368 (59%) |
| somi-rc | 58 of 58 | 454 of 578 (79%) | 244 of 368 (66%) |

## Protocol and spend

| Arm | Routed to | Tool or CLI | Mean passes | Gates | Escalated | Inline writes | Findings | Mean dollars per model | Mean weighted per agent | Split coverage |
|---|---|---|---|---|---|---|---|---|---|---|---|
| somi-prev | {"build":9} | {"tool":32,"none":26} | 0.40 | {} | 0 | 1 | {"Minor":19,"Nit":21,"Major":1} | {"claude-sonnet-5-5":0.162,"claude-opus-5-5":0.0478} | {"main":79652,"somi:somi-security-reviewer":10777,"unknown":2667} | 1.00 |
| somi-rc | {"build":4} | {"none":35,"tool":23} | 0.40 | {"open-blocking":1} | 0 | 0 | {"Minor":24,"Nit":24,"Major":2} | {"claude-sonnet-5-5":0.1689,"claude-opus-5-5":0.0543} | {"main":81608,"somi:somi-security-reviewer":11900,"unknown":3162} | 1.00 |

## Reading

To be written by a person: read 10 transcripts first, then say what the figures mean. An inconclusive result is published as inconclusive, with every figure.

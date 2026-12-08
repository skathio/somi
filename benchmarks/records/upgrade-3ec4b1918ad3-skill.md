# Benchmark record: upgrade

- Session model: claude-sonnet-5-5, low tier claude-haiku-5-5, high tier claude-opus-5-5
- Rule hash: 3ec4b1918ad32afcf853c57fca87cd454e01cbbfbb6c9027aa8422919b09f917
- Host: {"cpu":"Intel(R) Core(TM) i7-6700HQ CPU @ 2.60GHz","cores":8,"memGb":15,"os":"6.8.0-151-generic","node":"v26.2.0"}
- Draws recorded: 116 of 116. Dollars are the CLI's estimate.

## Results first

Ranked by strict successes, then by correct work with valid tests, then by cost (within 10% is a tie). Tests are valid when the cases that pass on the reference solution kill at least 60% of its mutants; a case that fails on the reference does not count.

| Rank | Arm | Draws | Hidden tests pass | Own tests valid | Both | Quality gate | Strict successes | Mean dollars | On the cost front |
|---|---|---|---|---|---|---|---|---|---|
| 1 | somi-prev | 58 | 54 | 42 | 41 | 56 | 39 | 0.211 | yes |
| 2 | somi-rc | 58 | 53 | 40 | 40 | 55 | 39 | 0.230 | yes |

## Arms

| Arm | Draws | Solved | pass@1 | pass^k | Weighted per solved | Dollars per solved | Minutes per solved | Labels |
|---|---|---|---|---|---|---|---|---|
| somi-prev | 58 | 54 | 0.90 | 0.81 | 100547 | 0.227 | 1.1 | {"finished":58} |
| somi-rc | 58 | 53 | 0.90 | 0.86 | 108757 | 0.252 | 1.1 | {"finished":58} |

## By segment

Each segment is reported on its own and has its own guard. Moves to the high tier are the draws that the high tier's model served in part.

| Segment | Arm | Tasks | Draws | Solved | Dollars per solved | Minutes per solved | Moves to the high tier |
|---|---|---|---|---|---|---|---|
| small | somi-prev | 16 | 48 | 44 | 0.200 | 1.0 | 21 of 48 |
| small | somi-rc | 16 | 48 | 43 | 0.220 | 1.0 | 21 of 48 |
| medium | somi-prev | 5 | 10 | 10 | 0.348 | 1.7 | 2 of 10 |
| medium | somi-rc | 5 | 10 | 10 | 0.386 | 1.9 | 2 of 10 |

## Against somi-prev

Ratios are per draw, blocked by task, with a 90% interval.

| Arm | Weighted tokens | Dollars | Wall time |
|---|---|---|---|
| somi-rc | 1.05 (1.02 to 1.09) | 1.08 (1.05 to 1.11) | 1.00 (0.96 to 1.04) |

## New metrics: clean-code rules

Violations per 100 changed lines of each rule the clean-code candidate joined to its gate, on every arm's JavaScript, TypeScript and Python draws. Changed lines are the lines a draw added or changed in product files of those languages, from the workspace's first commit. These figures never decide a strict success.

| Arm | Draws measured | Changed lines | class-methods per 100 changed lines |
|---|---|---|---|
| somi-prev | 56 | 3915 | 0.00 |
| somi-rc | 56 | 4149 | 0.00 |

- C# draws, not measured: MD4-audit-cs (4 draws).

## Upgrade verdict

somi-rc against somi-prev, both on the plain flow, per draw and blocked by task, with a 90% interval. Findings are those of the candidate's own gate on each draw's work, per 100 changed product lines, in both arms alike; strict success is scored with the frozen gate at the pin. The bar, fixed before any result: dollars at most 1.5x, findings (failing and advice together) at most 0.8x, and strict successes at most 1 lower in every 10 draws of the previous release.

| Candidate | Dollars | Wall minutes | Findings per 100 changed lines | Failing | Advice | Strict successes (previous) | Clears the bar | Why not |
|---|---|---|---|---|---|---|---|---|
| somi-rc | 1.08 (1.05 to 1.11) | 1.00 (0.96 to 1.04) | 0.96 (0.79 to 1.17) | 1.15 (0.17 to 7.57) | 0.95 (0.77 to 1.16) | 39 (39) | no | findings per 100 changed lines 0.96x the baseline's, over 0.8x |

| Rule | somi-prev | somi-rc |
|---|---|---|
| test-without-assertion | 26 | 30 |
| scoped-short-name | 26 | 20 |
| unused-export | 22 | 22 |
| single-use-indirection | 18 | 24 |
| condition-complexity | 9 | 7 |
| clone | 8 | 7 |
| empty-function | 2 | 4 |
| pass-through | 3 | 2 |
| class-cohesion | 2 | 2 |
| io-import-added | 1 | 3 |
| speculative-interface | 2 | 2 |
| export-growth | 1 | 2 |
| nested-ternary | 2 | 1 |
| unused-interface-surface | 2 | 0 |
| unanalyzed | 0 | 1 |

## Own tests

Tests each draw added or changed, run case by case on the reference solution and on each of its recorded mutants. A case that fails on the reference pins something the reference does differently, often a detail the task leaves open, and is left out. Mutants are counted for draws with at least one agreeing case.

| Arm | Draws with tests | Cases agreeing with the reference | Mutants killed |
|---|---|---|---|
| somi-prev | 58 of 58 | 319 of 406 (79%) | 252 of 368 (68%) |
| somi-rc | 58 of 58 | 457 of 563 (81%) | 239 of 368 (65%) |

## Protocol and spend

| Arm | Routed to | Tool or CLI | Mean passes | Gates | Escalated | Inline writes | Findings | Mean dollars per model | Mean weighted per agent | Split coverage |
|---|---|---|---|---|---|---|---|---|---|---|---|
| somi-prev | {"build":6} | {"tool":28,"none":30} | 0.34 | {} | 0 | 1 | {"Minor":19,"Nit":20} | {"claude-sonnet-5-5":0.1621,"claude-opus-5-5":0.0493} | {"main":79637,"somi:somi-security-reviewer":11317,"unknown":2660} | 1.00 |
| somi-rc | {"build":10,"debug":1} | {"tool":28,"none":30} | 0.41 | {} | 0 | 0 | {"Minor":29,"Nit":22,"Major":3} | {"claude-sonnet-5-5":0.1732,"claude-opus-5-5":0.0566} | {"main":83659,"somi:somi-security-reviewer":12797,"unknown":2926} | 1.00 |

## Reading

To be written by a person: read 10 transcripts first, then say what the figures mean. An inconclusive result is published as inconclusive, with every figure.

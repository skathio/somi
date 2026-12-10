# Benchmark record: upgrade

- Session model: claude-sonnet-5-5, low tier claude-haiku-5-5, high tier claude-opus-5-5
- Rule hash: 3ec4b1918ad32afcf853c57fca87cd454e01cbbfbb6c9027aa8422919b09f917
- Host: {"cpu":"Intel(R) Core(TM) i7-6700HQ CPU @ 2.60GHz","cores":8,"memGb":15,"os":"6.8.0-151-generic","node":"v26.2.0"}
- Draws recorded: 116 of 116. Dollars are the CLI's estimate.

## Results first

Ranked by strict successes, then by correct work with valid tests, then by cost (within 10% is a tie). Tests are valid when the cases that pass on the reference solution kill at least 60% of its mutants; a case that fails on the reference does not count.

| Rank | Arm | Draws | Hidden tests pass | Own tests valid | Both | Quality gate | Strict successes | Mean dollars | On the cost front |
|---|---|---|---|---|---|---|---|---|---|
| 1 | somi-prev | 58 | 57 | 41 | 41 | 56 | 40 | 0.203 | yes |
| 2 | somi-rc | 58 | 55 | 38 | 36 | 57 | 36 | 0.217 | no |

## Arms

| Arm | Draws | Solved | pass@1 | pass^k | Weighted per solved | Dollars per solved | Minutes per solved | Labels |
|---|---|---|---|---|---|---|---|---|
| somi-prev | 58 | 57 | 1.00 | 0.95 | 91434 | 0.206 | 1.0 | {"finished":58} |
| somi-rc | 58 | 55 | 0.95 | 0.86 | 100218 | 0.229 | 1.1 | {"finished":57,"stopped-at-gate:budget":1} |

## By segment

Each segment is reported on its own and has its own guard. Moves to the high tier are the draws that the high tier's model served in part.

| Segment | Arm | Tasks | Draws | Solved | Dollars per solved | Minutes per solved | Moves to the high tier |
|---|---|---|---|---|---|---|---|
| small | somi-prev | 16 | 48 | 47 | 0.174 | 0.8 | 21 of 48 |
| small | somi-rc | 16 | 48 | 46 | 0.194 | 0.9 | 21 of 48 |
| medium | somi-prev | 5 | 10 | 10 | 0.358 | 1.7 | 2 of 10 |
| medium | somi-rc | 5 | 10 | 9 | 0.403 | 2.2 | 1 of 10 |

## Against somi-prev

Ratios are per draw, blocked by task, with a 90% interval.

| Arm | Weighted tokens | Dollars | Wall time |
|---|---|---|---|
| somi-rc | 1.05 (1.01 to 1.10) | 1.06 (1.01 to 1.11) | 1.07 (1.02 to 1.11) |

## New metrics: clean-code rules

Violations per 100 changed lines of each rule the clean-code candidate joined to its gate, on every arm's JavaScript, TypeScript and Python draws. Changed lines are the lines a draw added or changed in product files of those languages, from the workspace's first commit. These figures never decide a strict success.

| Arm | Draws measured | Changed lines | class-methods per 100 changed lines |
|---|---|---|---|
| somi-prev | 56 | 3791 | 0.00 |
| somi-rc | 56 | 3976 | 0.00 |

- C# draws, not measured: MD4-audit-cs (4 draws).

## Upgrade verdict

somi-rc against somi-prev, both on the plain flow, per draw and blocked by task, with a 90% interval. Findings are those of the candidate's own gate on each draw's work, per 100 changed product lines, in both arms alike; strict success is scored with the frozen gate at the pin. The bar, fixed before any result: dollars at most 1.5x, findings (failing and advice together) at most 0.8x, and strict successes at most 1 lower in every 10 draws of the previous release.

| Candidate | Dollars | Wall minutes | Findings per 100 changed lines | Failing | Advice | Strict successes (previous) | Clears the bar | Why not |
|---|---|---|---|---|---|---|---|---|
| somi-rc | 1.06 (1.01 to 1.11) | 1.07 (1.02 to 1.11) | 1.10 (0.88 to 1.36) | 0.45 (0.08 to 2.54) | 1.18 (0.94 to 1.47) | 36 (40) | no | findings per 100 changed lines 1.10x the baseline's, over 0.8x |

| Rule | somi-prev | somi-rc |
|---|---|---|
| test-without-assertion | 24 | 32 |
| scoped-short-name | 21 | 34 |
| unused-export | 20 | 23 |
| single-use-indirection | 16 | 14 |
| condition-complexity | 13 | 8 |
| clone | 9 | 0 |
| export-growth | 1 | 4 |
| io-import-added | 3 | 2 |
| nested-ternary | 4 | 1 |
| pass-through | 1 | 4 |
| speculative-interface | 2 | 3 |
| suppression | 0 | 4 |
| class-cohesion | 1 | 2 |
| empty-function | 2 | 1 |
| unused-import | 0 | 2 |
| concrete-override | 0 | 1 |
| null-collection | 1 | 0 |
| unused-binding | 1 | 0 |

## Own tests

Tests each draw added or changed, run case by case on the reference solution and on each of its recorded mutants. A case that fails on the reference pins something the reference does differently, often a detail the task leaves open, and is left out. Mutants are counted for draws with at least one agreeing case.

| Arm | Draws with tests | Cases agreeing with the reference | Mutants killed |
|---|---|---|---|
| somi-prev | 58 of 58 | 318 of 396 (80%) | 253 of 368 (69%) |
| somi-rc | 58 of 58 | 323 of 430 (75%) | 239 of 368 (65%) |

## Protocol and spend

| Arm | Routed to | Tool or CLI | Mean passes | Gates | Escalated | Inline writes | Findings | Mean dollars per model | Mean weighted per agent | Split coverage |
|---|---|---|---|---|---|---|---|---|---|---|---|
| somi-prev | {"build":9} | {"tool":29,"none":29} | 0.33 | {} | 0 | 2 | {"Minor":16,"Nit":19} | {"claude-sonnet-5-5":0.1587,"claude-opus-5-5":0.0438} | {"main":77533,"somi:somi-security-reviewer":10008,"unknown":2317} | 1.00 |
| somi-rc | {"build":6} | {"tool":28,"none":30} | 0.34 | {} | 0 | 0 | {"Minor":22,"Nit":18,"Major":2} | {"claude-sonnet-5-5":0.1667,"claude-opus-5-5":0.05} | {"main":81258,"somi:somi-security-reviewer":11323,"unknown":2453} | 1.00 |

## Reading

To be written by a person: read 10 transcripts first, then say what the figures mean. An inconclusive result is published as inconclusive, with every figure.

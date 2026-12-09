# Calibration of the 5.5.0 gate checks, 2026-12-06

5.5.0 adds 55 checks to the quality gate, from the 2026-12 code quality research: the gate candidates, the follow-ups of [follow-ups-2026-12](follow-ups-2026-12.md), and the class cohesion and flag argument checks 5.4.0 left out. This record measures each one on known-good code and decides, by one rule, which of them fail a change:

- A check fails a change when each of its shares below is at most 5% on every corpus it applies to.
- Every other check is advice. Advice is always reported and never fails.
- No check was dropped. The split is in `scripts/lib/quality/findings.mjs` (`ADVISORY`) and is not configuration.

The measuring script is `calibrate-checks.mjs` in the folder above this one, and `check-units.mjs` beside it counts each check's unit.

## Corpus

These are the 23 projects of the [2026-11-12](calibration-2026-11-12.md) and [Python](calibration-2026-11-12-python.md) records, cloned in full at the same commits. The history checks need a full clone.

| Corpus | Projects |
|---|---|
| JavaScript/TypeScript | axios@4ee8d46fc463, date-fns@a9739fb3e538, eslint@34a8b1b978f0, express@43fca52d28a4, fastify@0b076ca595d1, immer@784c86bb234e, zustand@9fed2eb2f3af, prettier@b57abac13217, svelte@ff7404cccd5f, TanStack Query@10123d9884db, vite@3e1a86e6c87a, vue core@7c8a0f704f6e |
| Python | requests@3c7baaa05ab4, flask@49943b5a9441, click@8abb77a8432e, httpx@b5addb64f016, rich@3a109ccdffe5, attrs@9d9f94a043de, pytest@fc9a7ef678f6, black@b4f1fcae4882 |
| C# | AutoMapper@9c31182a3eb9, Newtonsoft.Json@52fa3aef1f2c, serilog@43105b350953 |

The gate scored these files at HEAD:

| Corpus | Product files | Test files | TypeScript product files | Stylesheets | Recent commits scored |
|---|---|---|---|---|---|
| JavaScript/TypeScript | 4,123 | 8,711 | 2,398 | 309 | 359 |
| Python | 395 | 707 | 0 | 0 | 320 |
| C# | 412 | 1,231 | 0 | 0 | 90 |

## The shares

**Flagged at HEAD.** The whole tree at HEAD is scored as one change that adds it, so every check sees all of the code. Two shares are read from that one pass.

*The share of units.* This is the share of what the check checks that it flags: its unit, as its calibration plan in the research or in [follow-ups-2026-12](follow-ups-2026-12.md) names it, such as a catch clause for `broad-catch` or a conditional expression for `nested-ternary`. `check-units.mjs` counts the units in every scored file the check reads, and a finding flags the smallest unit its line is in. A unit holds any number of findings and counts once. A finding in no unit counts as one more unit, flagged, so a unit counted too narrowly can only raise the share. The column "Unit" in the results names what was counted.

*The share of files.* This is the files the check flags, out of the files it can flag:
- the product files, for most checks;
- the test files, for `sleep-in-test` and `trivial-assertion`;
- the TypeScript product files, for `explicit-any` and `non-null-assertion`;
- the stylesheets, for the four `css-` checks.

A file counts once, however many findings it holds. A check that reads test files as well is still divided by product files only, which can only raise this share. The units are counted in the files the check is divided by, so for such a check the two counts are not of the same files.

Neither share is always the higher. One flagged unit flags its whole file, so the file share is usually higher. Where the flagged units sit in a few files that hold few units each, the unit share is higher: `broad-catch` flags 4 of 412 C# product files, and 5 of the 41 catch clauses in them.

Three kinds of check have a unit of their own:
- **A file is the unit.** For `hotspot`, `co-change`, `env-read`, `module-state`, `sleep-in-test`, `export-growth`, `repeated-short-copy`, `uncovered-added-lines` and a Python `cycle`, the plan's unit is a file or a module, or a commit that a tree added at once cannot show. Their share of units is their share of files.
- **A commit is the unit.** `interface-widened`, `contract-changed`, `shared-code-changed`, `io-import-added`, `no-test-change`, `dependency-spread` and `cycle-grown` look only at what a change does to code that was already there. A whole tree added at once gives them nothing to compare, so they flag nothing at HEAD by construction, and their commit share is their share of units.
- **The history checks.** They get no history from an empty base, so at HEAD they are read from HEAD's own last 1,000 commits, merges counted. `hotspot` counts the files that are hotspots now. `co-change` counts the files with a partner they nearly always change with, which a change touching them alone would be told about.

Where a plan's unit needs the rest of the repository to tell, the unit counted is the wider one that one file shows, and the share is then lower than the plan's unit would give:
- `degenerate-override`, `override-arity` and `concrete-override` are counted per method of a class that has a base class (in C#, per method marked `override`), not per override of a method the repository defines.
- `inheritance-depth` is counted per class with a base class, wherever the base is defined.
- `unused-interface-surface`, `repeated-type-switch`, `type-switch`, `flag-argument` and `single-use-indirection` are counted per function, not per function that takes an interface, holds a type switch, takes a boolean or is not exported.
- `scoped-short-name` and `numbered-sibling-name` are counted per declared variable. A parameter is not counted, so a finding on one is a unit of its own.
- `env-read` and `module-state` are counted per product file.

Of these, `degenerate-override`, `override-arity`, `inheritance-depth` and `repeated-type-switch` fail a change. Each flags at most 1.5% of files on every corpus, and the first three flag 9 files or fewer on each.

**Recent commits it reports on.** This is the share of each project's recent non-merge commits, scored against their parent at the default limits, on which the check reports anything. The open question "how many recent commits" is settled as the earlier records did: the last 30 that touched the corpus language for JavaScript, TypeScript and C#, and the last 40 for Python. zustand has 29 such commits.

**Coverage.** `uncovered-added-lines` only runs where the project has a coverage report, and none of the 23 projects commits one. For this record click's tests were run with coverage.py, once at HEAD and once at each of its 40 recent commits, to make a real `coverage.xml` each time. It is measured on click alone.

**Which share counts.** The request asks for the share of what a check checks that it flags at HEAD, and the share of recent commits. All three shares have to be at most 5% for a check to fail a change: the units, the files and the commits. The column "Highest share at HEAD" is the higher of the first two. So a check that alarms often on known-good code by any of the three measures stays advice. Judging by the share of units alone would fail more changes: `todo-added`, `empty-function`, `identical-branches`, `css-empty-block`, `unused-interface-surface`, `flag-argument`, `double-negative` and `numbered-sibling-name` are at most 5% of units and of commits everywhere, and over 5% of files on a corpus. They stay advice, and two of them, `unused-interface-surface` and `flag-argument`, have a unit here that is wider than their plan's.

## Results

| Check | Corpus | Highest share at HEAD | Recent commits it reports on | Commits | Files flagged at HEAD | Files | Unit | Units flagged at HEAD | Units | Verdict | Planted cases caught |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `commented-out-code` | JavaScript/TypeScript | 0.9% | 0.3% | 1 of 359 | 0.9% | 37 of 4123 product files | comment block | 0.2% | 51 of 29708 | fails | — |
| `commented-out-code` | Python | 3.0% | 0.6% | 2 of 320 | 3.0% | 12 of 395 product files | comment block | 0.4% | 20 of 4450 | fails | — |
| `commented-out-code` | C# | 0.2% | 0.0% | 0 of 90 | 0.2% | 1 of 412 product files | comment block | 0.0% | 1 of 2712 | fails | — |
| `todo-added` | JavaScript/TypeScript | 5.5% | 0.6% | 2 of 359 | 5.5% | 228 of 4123 product files | comment block | 0.8% | 244 of 29708 | advice | — |
| `todo-added` | Python | 14.4% | 1.9% | 6 of 320 | 14.4% | 57 of 395 product files | comment block | 1.5% | 65 of 4450 | advice | — |
| `todo-added` | C# | 0.7% | 2.2% | 2 of 90 | 0.7% | 3 of 412 product files | comment block | 0.1% | 3 of 2712 | advice | — |
| `empty-function` | JavaScript/TypeScript | 0.8% | 0.0% | 0 of 359 | 0.8% | 34 of 4123 product files | named function | 0.4% | 52 of 14311 | advice | — |
| `empty-function` | Python | 10.9% | 1.6% | 5 of 320 | 10.9% | 43 of 395 product files | named function | 1.9% | 126 of 6538 | advice | — |
| `empty-function` | C# | 1.6% | 0.0% | 0 of 90 | 0.7% | 3 of 412 product files | named function | 1.6% | 73 of 4551 | advice | — |
| `unreachable-code` | JavaScript/TypeScript | 0.5% | 0.0% | 0 of 359 | 0.5% | 21 of 4123 product files | block with a jump | 0.0% | 0 of 22267 | fails | — |
| `unreachable-code` | Python | 0.3% | 0.0% | 0 of 320 | 0.3% | 1 of 395 product files | block with a jump | 0.0% | 0 of 7225 | fails | — |
| `identical-branches` | JavaScript/TypeScript | 0.8% | 0.0% | 0 of 359 | 0.8% | 32 of 4123 product files | branch chain | 0.2% | 17 of 8862 | advice | — |
| `identical-branches` | Python | 7.6% | 0.3% | 1 of 320 | 7.6% | 30 of 395 product files | branch chain | 0.7% | 14 of 2077 | advice | — |
| `identical-branches` | C# | 1.0% | 1.1% | 1 of 90 | 1.0% | 4 of 412 product files | branch chain | 0.5% | 4 of 807 | advice | — |
| `identical-functions` | JavaScript/TypeScript | 0.6% | 0.0% | 0 of 359 | 0.6% | 23 of 4123 product files | function of 3 lines or more | 0.2% | 40 of 18022 | fails | — |
| `identical-functions` | Python | 0.8% | 0.3% | 1 of 320 | 0.8% | 3 of 395 product files | function of 3 lines or more | 0.1% | 4 of 5595 | fails | — |
| `identical-functions` | C# | 0.2% | 1.1% | 1 of 90 | 0.2% | 1 of 412 product files | function of 3 lines or more | 0.0% | 1 of 2620 | fails | — |
| `throw-literal` | JavaScript/TypeScript | 0.2% | 0.0% | 0 of 359 | 0.0% | 2 of 4123 product files | throw or raise | 0.2% | 2 of 1098 | fails | — |
| `broad-catch` | Python | 5.0% | 0.0% | 0 of 320 | 4.3% | 17 of 395 product files | catch clause | 5.0% | 37 of 746 | advice | — |
| `broad-catch` | C# | 12.2% | 0.0% | 0 of 90 | 1.0% | 4 of 412 product files | catch clause | 12.2% | 5 of 41 | advice | — |
| `rethrow-loses-stack` | C# | 0.0% | 0.0% | 0 of 90 | 0.0% | 0 of 412 product files | catch clause that names its exception | 0.0% | 0 of 30 | fails | — |
| `lost-cause` | JavaScript/TypeScript | 5.4% | 0.6% | 2 of 359 | 0.2% | 10 of 4123 product files | throw or raise in a handler | 5.4% | 9 of 168 | advice | — |
| `lost-cause` | Python | 17.6% | 0.0% | 0 of 320 | 4.6% | 18 of 395 product files | throw or raise in a handler | 17.6% | 44 of 250 | advice | — |
| `mutable-default` | Python | 0.0% | 0.0% | 0 of 320 | 0.0% | 0 of 395 product files | function with a default parameter | 0.0% | 0 of 1040 | fails | — |
| `unused-private-member` | JavaScript/TypeScript | 1.5% | 0.0% | 0 of 359 | 0.8% | 31 of 4123 product files | private member | 1.5% | 9 of 605 | fails | — |
| `unused-private-member` | Python | 0.0% | 0.0% | 0 of 320 | 0.0% | 0 of 395 product files | private member | 0.0% | 0 of 1 | fails | — |
| `unused-private-member` | C# | 1.5% | 0.0% | 0 of 90 | 1.5% | 6 of 412 product files | private member | 0.2% | 2 of 809 | fails | — |
| `explicit-any` | JavaScript/TypeScript | 13.7% | 3.3% | 12 of 359 | 11.8% | 283 of 2398 TypeScript product files | function | 13.7% | 1522 of 11132 | advice | — |
| `non-null-assertion` | JavaScript/TypeScript | 8.1% | 7.2% | 26 of 359 | 8.1% | 194 of 2398 TypeScript product files | function | 5.8% | 592 of 10156 | advice | — |
| `condition-complexity` | JavaScript/TypeScript | 9.7% | 5.3% | 19 of 359 | 9.7% | 401 of 4123 product files | function | 2.8% | 630 of 22567 | advice | — |
| `condition-complexity` | Python | 7.1% | 2.8% | 9 of 320 | 7.1% | 28 of 395 product files | function | 0.8% | 54 of 6644 | advice | — |
| `condition-complexity` | C# | 4.4% | 0.0% | 0 of 90 | 4.4% | 18 of 412 product files | function | 0.2% | 11 of 4941 | advice | — |
| `nested-ternary` | JavaScript/TypeScript | 7.0% | 1.9% | 7 of 359 | 4.8% | 198 of 4123 product files | conditional expression | 7.0% | 358 of 5103 | advice | — |
| `nested-ternary` | Python | 2.5% | 0.0% | 0 of 320 | 2.5% | 10 of 395 product files | conditional expression | 1.0% | 7 of 701 | advice | — |
| `nested-ternary` | C# | 2.7% | 0.0% | 0 of 90 | 1.2% | 5 of 412 product files | conditional expression | 2.7% | 10 of 365 | advice | — |
| `magic-number` | JavaScript/TypeScript | 0.2% | 0.0% | 0 of 359 | 0.2% | 8 of 4123 product files | number in a function | 0.0% | 5 of 16685 | fails | — |
| `magic-number` | Python | 0.8% | 0.3% | 1 of 320 | 0.8% | 3 of 395 product files | number in a function | 0.1% | 6 of 5985 | fails | — |
| `magic-number` | C# | 0.5% | 0.0% | 0 of 90 | 0.5% | 2 of 412 product files | number in a function | 0.2% | 2 of 1285 | fails | — |
| `trivial-assertion` | JavaScript/TypeScript | 0.1% | 0.0% | 0 of 359 | 0.1% | 7 of 8711 test files | assertion | 0.0% | 10 of 46441 | fails | — |
| `trivial-assertion` | Python | 0.0% | 0.0% | 0 of 320 | 0.0% | 0 of 707 test files | assertion | 0.0% | 0 of 13099 | fails | — |
| `trivial-assertion` | C# | 0.0% | 0.0% | 0 of 90 | 0.0% | 0 of 1231 test files | assertion | 0.0% | 0 of 12107 | fails | — |
| `async-void` | C# | 0.0% | 0.0% | 0 of 90 | 0.0% | 0 of 412 product files | function | 0.0% | 0 of 4941 | fails | — |
| `inheritance-depth` | JavaScript/TypeScript | 0.0% | 0.0% | 0 of 359 | 0.0% | 0 of 4123 product files | class with a base class | 0.0% | 0 of 177 | fails | — |
| `inheritance-depth` | Python | 0.0% | 0.0% | 0 of 320 | 0.0% | 0 of 395 product files | class with a base class | 0.0% | 0 of 506 | fails | — |
| `inheritance-depth` | C# | 0.0% | 0.0% | 0 of 90 | 0.0% | 0 of 412 product files | class with a base class | 0.0% | 0 of 275 | fails | — |
| `no-test-change` | JavaScript/TypeScript | 0.0% | 0.3% | 1 of 359 | 0.0% | 0 of 4123 product files | commit | the commit share | — | fails | — |
| `no-test-change` | Python | 0.0% | 0.9% | 3 of 320 | 0.0% | 0 of 395 product files | commit | the commit share | — | fails | — |
| `no-test-change` | C# | 0.0% | 1.1% | 1 of 90 | 0.0% | 0 of 412 product files | commit | the commit share | — | fails | — |
| `css-duplicate-property` | JavaScript/TypeScript | 1.0% | 0.0% | 0 of 359 | 1.0% | 3 of 309 stylesheets | rule set | 0.2% | 3 of 1428 | fails | — |
| `css-duplicate-selector` | JavaScript/TypeScript | 3.9% | 0.0% | 0 of 359 | 3.9% | 12 of 309 stylesheets | rule set | 2.1% | 30 of 1428 | fails | — |
| `css-empty-block` | JavaScript/TypeScript | 6.1% | 0.0% | 0 of 359 | 6.1% | 19 of 309 stylesheets | rule set | 4.6% | 67 of 1463 | advice | — |
| `css-shorthand-override` | JavaScript/TypeScript | 4.5% | 0.0% | 0 of 359 | 4.5% | 14 of 309 stylesheets | rule set | 1.0% | 14 of 1428 | fails | — |
| `repeated-short-copy` | JavaScript/TypeScript | 2.9% | 1.1% | 4 of 359 | 2.9% | 119 of 4123 product files | file | 2.9% | 119 of 4123 | fails | — |
| `repeated-short-copy` | Python | 2.8% | 0.9% | 3 of 320 | 2.8% | 11 of 395 product files | file | 2.8% | 11 of 395 | fails | — |
| `repeated-short-copy` | C# | 0.5% | 0.0% | 0 of 90 | 0.5% | 2 of 412 product files | file | 0.5% | 2 of 412 | fails | — |
| `trivial-comment` | JavaScript/TypeScript | 1.8% | 0.0% | 0 of 359 | 1.8% | 76 of 4123 product files | function with a comment above it | 1.3% | 92 of 6834 | fails | — |
| `trivial-comment` | Python | 0.0% | 0.0% | 0 of 320 | 0.0% | 0 of 395 product files | function with a comment above it | 0.0% | 0 of 68 | fails | — |
| `trivial-comment` | C# | 0.7% | 0.0% | 0 of 90 | 0.7% | 3 of 412 product files | function with a comment above it | 0.4% | 5 of 1341 | fails | — |
| `degenerate-override` | JavaScript/TypeScript | 0.1% | 0.0% | 0 of 359 | 0.0% | 1 of 4123 product files | method that can override | 0.1% | 1 of 958 | fails | 60 of 60 |
| `degenerate-override` | Python | 0.5% | 0.0% | 0 of 320 | 0.5% | 2 of 395 product files | method that can override | 0.1% | 2 of 1487 | fails | 40 of 40 |
| `degenerate-override` | C# | 0.0% | 0.0% | 0 of 90 | 0.0% | 0 of 412 product files | method that can override | 0.0% | 0 of 303 | fails | 14 of 14 |
| `interface-widened` | JavaScript/TypeScript | 0.0% | 2.2% | 8 of 359 | 0.0% | 0 of 4123 product files | commit | the commit share | — | fails | 26 of 26 |
| `interface-widened` | Python | 0.0% | 0.0% | 0 of 320 | 0.0% | 0 of 395 product files | commit | the commit share | — | fails | 40 of 40 |
| `interface-widened` | C# | 0.0% | 0.0% | 0 of 90 | 0.0% | 0 of 412 product files | commit | the commit share | — | fails | 15 of 15 |
| `speculative-interface` | JavaScript/TypeScript | 5.0% | 0.3% | 1 of 359 | 1.2% | 50 of 4123 product files | interface or abstract class | 5.0% | 84 of 1686 | advice | 26 of 26 |
| `speculative-interface` | Python | 37.5% | 0.0% | 0 of 320 | 1.5% | 6 of 395 product files | interface or abstract class | 37.5% | 6 of 16 | advice | 40 of 40 |
| `contract-changed` | JavaScript/TypeScript | 0.0% | 0.0% | 0 of 359 | 0.0% | 0 of 4123 product files | commit | the commit share | — | fails | 60 of 60 |
| `contract-changed` | Python | 0.0% | 0.0% | 0 of 320 | 0.0% | 0 of 395 product files | commit | the commit share | — | fails | 40 of 40 |
| `override-arity` | JavaScript/TypeScript | 0.0% | 0.0% | 0 of 359 | 0.0% | 0 of 4123 product files | method that can override | 0.0% | 0 of 199 | fails | 34 of 34 |
| `override-arity` | Python | 1.5% | 0.0% | 0 of 320 | 1.5% | 6 of 395 product files | method that can override | 0.9% | 13 of 1487 | fails | 40 of 40 |
| `concrete-override` | JavaScript/TypeScript | 4.6% | 0.0% | 0 of 359 | 0.7% | 27 of 4123 product files | method that can override | 4.6% | 35 of 759 | advice | 26 of 26 |
| `concrete-override` | Python | 7.4% | 1.3% | 4 of 320 | 6.1% | 24 of 395 product files | method that can override | 7.4% | 110 of 1487 | advice | 40 of 40 |
| `concrete-override` | C# | 7.6% | 1.1% | 1 of 90 | 2.2% | 9 of 412 product files | method that can override | 7.6% | 23 of 303 | advice | 14 of 14 |
| `repeated-type-switch` | JavaScript/TypeScript | 1.2% | 0.6% | 2 of 359 | 1.2% | 48 of 4123 product files | function | 0.7% | 152 of 22567 | fails | 60 of 60 |
| `repeated-type-switch` | Python | 1.0% | 0.0% | 0 of 320 | 1.0% | 4 of 395 product files | function | 0.2% | 10 of 6644 | fails | 40 of 40 |
| `repeated-type-switch` | C# | 0.2% | 1.1% | 1 of 90 | 0.2% | 1 of 412 product files | function | 0.0% | 2 of 4941 | fails | 14 of 14 |
| `module-state` | JavaScript/TypeScript | 2.3% | 0.3% | 1 of 359 | 2.3% | 96 of 4123 product files | file | 2.3% | 96 of 4123 | fails | 60 of 60 |
| `module-state` | Python | 2.5% | 0.3% | 1 of 320 | 2.5% | 10 of 395 product files | file | 2.5% | 10 of 395 | fails | 40 of 40 |
| `module-state` | C# | 2.4% | 0.0% | 0 of 90 | 2.4% | 10 of 412 product files | file | 2.4% | 10 of 412 | fails | 14 of 14 |
| `shared-code-changed` | JavaScript/TypeScript | 0.0% | 0.3% | 1 of 359 | 0.0% | 0 of 4123 product files | commit | the commit share | — | fails | 60 of 60 |
| `unused-interface-surface` | JavaScript/TypeScript | 2.0% | 0.6% | 2 of 359 | 2.0% | 84 of 4123 product files | function | 1.2% | 122 of 10132 | advice | 26 of 26 |
| `unused-interface-surface` | C# | 6.6% | 0.0% | 0 of 90 | 6.6% | 27 of 412 product files | function | 0.8% | 40 of 4941 | advice | 14 of 14 |
| `io-import-added` | JavaScript/TypeScript | 0.0% | 0.0% | 0 of 359 | 0.0% | 0 of 4123 product files | commit | the commit share | — | fails | 50 of 50 |
| `io-import-added` | Python | 0.0% | 0.3% | 1 of 320 | 0.0% | 0 of 395 product files | commit | the commit share | — | fails | 36 of 36 |
| `io-import-added` | C# | 0.0% | 0.0% | 0 of 90 | 0.0% | 0 of 412 product files | commit | the commit share | — | fails | 14 of 14 |
| `class-cohesion` | JavaScript/TypeScript | 32.6% | 0.6% | 2 of 359 | 2.4% | 99 of 4123 product files | class | 32.6% | 106 of 325 | advice | 60 of 60 |
| `class-cohesion` | Python | 32.9% | 3.8% | 12 of 320 | 32.9% | 130 of 395 product files | class | 28.8% | 287 of 997 | advice | 40 of 40 |
| `flag-argument` | JavaScript/TypeScript | 2.0% | 0.6% | 2 of 359 | 2.0% | 82 of 4123 product files | function | 0.5% | 108 of 22567 | advice | 60 of 60 |
| `flag-argument` | Python | 18.2% | 1.6% | 5 of 320 | 18.2% | 72 of 395 product files | function | 2.0% | 131 of 6644 | advice | 40 of 40 |
| `base-names-derived` | JavaScript/TypeScript | 4.5% | 0.0% | 0 of 359 | 0.0% | 1 of 4123 product files | base class with a subclass in its file | 4.5% | 1 of 22 | advice | 60 of 60 |
| `base-names-derived` | Python | 5.6% | 0.0% | 0 of 320 | 1.3% | 5 of 395 product files | base class with a subclass in its file | 5.6% | 5 of 90 | advice | 40 of 40 |
| `base-names-derived` | C# | 12.5% | 1.1% | 1 of 90 | 0.5% | 2 of 412 product files | base class with a subclass in its file | 12.5% | 2 of 16 | advice | 14 of 14 |
| `export-growth` | JavaScript/TypeScript | 6.4% | 0.0% | 0 of 359 | 6.4% | 264 of 4123 product files | file | 6.4% | 264 of 4123 | advice | 60 of 60 |
| `export-growth` | Python | 25.1% | 0.3% | 1 of 320 | 25.1% | 99 of 395 product files | file | 25.1% | 99 of 395 | advice | 35 of 35 |
| `export-growth` | C# | 26.5% | 3.3% | 3 of 90 | 26.5% | 109 of 412 product files | file | 26.5% | 109 of 412 | advice | 14 of 14 |
| `double-negative` | JavaScript/TypeScript | 2.8% | 0.6% | 2 of 359 | 2.8% | 115 of 4123 product files | if statement | 0.6% | 143 of 22923 | advice | 60 of 60 |
| `double-negative` | Python | 11.9% | 0.3% | 1 of 320 | 11.9% | 47 of 395 product files | if statement | 0.8% | 58 of 7019 | advice | 40 of 40 |
| `double-negative` | C# | 3.6% | 1.1% | 1 of 90 | 3.6% | 15 of 412 product files | if statement | 0.7% | 15 of 2235 | advice | 14 of 14 |
| `env-read` | JavaScript/TypeScript | 3.0% | 0.6% | 2 of 359 | 3.0% | 124 of 4123 product files | file | 3.0% | 124 of 4123 | advice | 48 of 48 |
| `env-read` | Python | 8.4% | 1.3% | 4 of 320 | 8.4% | 33 of 395 product files | file | 8.4% | 33 of 395 | advice | 38 of 38 |
| `scoped-short-name` | JavaScript/TypeScript | 11.3% | 2.5% | 9 of 359 | 11.3% | 466 of 4123 product files | declared variable | 1.2% | 427 of 35664 | advice | 60 of 60 |
| `scoped-short-name` | Python | 55.2% | 5.3% | 17 of 320 | 55.2% | 218 of 395 product files | declared variable | 2.4% | 332 of 13573 | advice | 40 of 40 |
| `scoped-short-name` | C# | 38.1% | 3.3% | 3 of 90 | 38.1% | 157 of 412 product files | declared variable | 2.5% | 71 of 2882 | advice | 14 of 14 |
| `query-name-writes` | JavaScript/TypeScript | 2.1% | 0.8% | 3 of 359 | 1.2% | 50 of 4123 product files | query-named function | 2.1% | 56 of 2616 | fails | 60 of 60 |
| `query-name-writes` | Python | 1.5% | 0.0% | 0 of 320 | 1.3% | 5 of 395 product files | query-named function | 1.5% | 6 of 401 | fails | 40 of 40 |
| `query-name-writes` | C# | 2.7% | 1.1% | 1 of 90 | 2.7% | 11 of 412 product files | query-named function | 1.6% | 7 of 438 | fails | 14 of 14 |
| `sleep-in-test` | JavaScript/TypeScript | 1.1% | 3.3% | 12 of 359 | 1.1% | 94 of 8711 test files | file | 1.1% | 94 of 8711 | fails | 60 of 60 |
| `sleep-in-test` | Python | 2.3% | 0.3% | 1 of 320 | 2.3% | 16 of 707 test files | file | 2.3% | 16 of 707 | fails | 40 of 40 |
| `sleep-in-test` | C# | 0.2% | 0.0% | 0 of 90 | 0.2% | 2 of 1231 test files | file | 0.2% | 2 of 1231 | fails | 15 of 15 |
| `numbered-sibling-name` | JavaScript/TypeScript | 1.0% | 0.6% | 2 of 359 | 1.0% | 43 of 4123 product files | declared variable | 0.3% | 109 of 35516 | advice | 60 of 60 |
| `numbered-sibling-name` | Python | 5.3% | 1.6% | 5 of 320 | 5.3% | 21 of 395 product files | declared variable | 0.4% | 55 of 13510 | advice | 40 of 40 |
| `numbered-sibling-name` | C# | 2.5% | 0.0% | 0 of 90 | 2.4% | 10 of 412 product files | declared variable | 2.5% | 72 of 2920 | advice | 14 of 14 |
| `bare-error` | JavaScript/TypeScript | 2.6% | 0.0% | 0 of 359 | 0.5% | 20 of 4123 product files | throw or raise | 2.6% | 29 of 1098 | fails | 60 of 60 |
| `bare-error` | Python | 3.5% | 0.0% | 0 of 320 | 3.5% | 14 of 395 product files | throw or raise | 0.0% | 0 of 1103 | fails | 40 of 40 |
| `null-collection` | JavaScript/TypeScript | 0.4% | 0.3% | 1 of 359 | 0.4% | 15 of 4123 product files | function with two or more returns | 0.4% | 16 of 3624 | fails | 60 of 60 |
| `null-collection` | Python | 1.0% | 0.3% | 1 of 320 | 1.0% | 4 of 395 product files | function with two or more returns | 0.6% | 7 of 1107 | fails | 40 of 40 |
| `null-collection` | C# | 0.0% | 0.0% | 0 of 90 | 0.0% | 0 of 412 product files | function with two or more returns | 0.0% | 0 of 514 | fails | 15 of 15 |
| `dependency-spread` | JavaScript/TypeScript | 1.9% | 0.3% | 1 of 359 | 1.9% | 77 of 4123 product files | commit | the commit share | — | fails | 60 of 60 |
| `dependency-spread` | Python | 2.5% | 0.3% | 1 of 320 | 2.5% | 10 of 395 product files | commit | the commit share | — | fails | 40 of 40 |
| `single-use-indirection` | JavaScript/TypeScript | 15.4% | 4.5% | 16 of 359 | 15.4% | 634 of 4123 product files | function | 6.1% | 1374 of 22567 | advice | 60 of 60 |
| `single-use-indirection` | Python | 14.2% | 2.5% | 8 of 320 | 14.2% | 56 of 395 product files | function | 1.8% | 122 of 6644 | advice | 40 of 40 |
| `single-use-indirection` | C# | 14.1% | 8.9% | 8 of 90 | 14.1% | 58 of 412 product files | function | 3.1% | 151 of 4941 | advice | 14 of 14 |
| `hotspot` | JavaScript/TypeScript | 2.8% | 17.5% | 63 of 359 | 2.8% | 114 of 4123 product files | file | 2.8% | 114 of 4123 | advice | 60 of 60 |
| `hotspot` | Python | 10.1% | 17.8% | 57 of 320 | 10.1% | 40 of 395 product files | file | 10.1% | 40 of 395 | advice | 40 of 40 |
| `hotspot` | C# | 2.7% | 5.6% | 5 of 90 | 2.7% | 11 of 412 product files | file | 2.7% | 11 of 412 | advice | 15 of 15 |
| `co-change` | JavaScript/TypeScript | 3.9% | 4.5% | 16 of 359 | 3.9% | 162 of 4123 product files | file | 3.9% | 162 of 4123 | advice | 60 of 60 |
| `co-change` | Python | 11.9% | 4.1% | 13 of 320 | 11.9% | 47 of 395 product files | file | 11.9% | 47 of 395 | advice | 40 of 40 |
| `co-change` | C# | 11.4% | 8.9% | 8 of 90 | 11.4% | 47 of 412 product files | file | 11.4% | 47 of 412 | advice | 15 of 15 |
| `uncovered-added-lines` | Python | 88.2% | 30.0% | 12 of 40 | 88.2% | 15 of 17 product files of click | file | 88.2% | 15 of 17 | advice | 40 of 40 |

25 checks are over 5% on at least one corpus by at least one share, so they are advice:

`todo-added`, `empty-function`, `identical-branches`, `broad-catch`, `lost-cause`, `explicit-any`, `non-null-assertion`, `condition-complexity`, `nested-ternary`, `speculative-interface`, `concrete-override`, `unused-interface-surface`, `class-cohesion`, `flag-argument`, `base-names-derived`, `export-growth`, `double-negative`, `env-read`, `scoped-short-name`, `numbered-sibling-name`, `single-use-indirection`, `hotspot`, `co-change`, `uncovered-added-lines` and `css-empty-block`.

The other 30 checks fail a change.

Five of the 25 are advice on their share of units alone. Their files and commits are at most 5% everywhere:
- `broad-catch`, 4 of 36 C# catch clauses;
- `lost-cause`, 44 of 250 Python raises inside a handler and 9 of 168 JavaScript and TypeScript ones;
- `nested-ternary`, 358 of 5,103 JavaScript and TypeScript conditional expressions;
- `speculative-interface`, 6 of 16 Python abstract classes;
- `base-names-derived`, 5 of 90 Python and 2 of 16 C# base classes with a subclass in their file.

Several of these rest on few units. The rule is applied as it stands, and a larger corpus or a benchmark run may move them.

## What the failing checks do to known-good commits together

Each failing check stays at most 5% on its own, but a commit can fail on any of them. Counted together, on the same recent commits:

| Corpus | Commits that fail on a new check | Share |
|---|---|---|
| JavaScript/TypeScript | 31 of 359 | 8.6% |
| Python | 12 of 320 | 3.8% |
| C# | 2 of 90 | 2.2% |

These come on top of what the 5.4 rules already fail. Most of the JavaScript/TypeScript count comes from three checks:
- `sleep-in-test`, 12 commits;
- `interface-widened`, 8 commits;
- `repeated-short-copy`, 4 commits.

The rule in the request is per check, so the combined count does not move any of them to advice. The maintainer's paired somi-bench run on the release candidate is where it can be weighed.

## Candidates that widen a check the gate already had

Seven of the gate candidates add no rule of their own: they take a check the gate already had into another language. Their shares were read from the same runs as the table above, under the rule they widen, on the corpus of the language they add. A test check is divided by the test files, and its units are counted in them.

| Candidate | Check | Corpus | Highest share at HEAD | Recent commits it reports on | Commits | Files flagged at HEAD | Files | Unit | Units flagged at HEAD | Units | Verdict |
|---|---|---|---|---|---|---|---|---|---|---|---|
| G-12 | `unused-import` | JavaScript/TypeScript | 0.2% | 0.0% | 0 of 359 | 0.2% | 8 of 4123 product files | imported name | 0.2% | 38 of 19767 | advice, as before |
| G-13 | `unused-binding` | Python | 21.0% | 3.8% | 12 of 320 | 21.0% | 83 of 395 product files | local variable | 0.1% | 9 of 10579 | advice, as before |
| G-13 | `unused-binding` | C# | 12.6% | 0.0% | 0 of 90 | 12.6% | 52 of 412 product files | local variable | 0.1% | 2 of 1808 | advice, as before |
| G-21 | `skipped-test` | Python | 0.0% | 0.0% | 0 of 320 | 0.0% | 0 of 707 test files | test function | 0.0% | 0 of 6542 | advice, as before |
| G-21 | `skipped-test` | C# | 0.0% | 0.0% | 0 of 90 | 0.0% | 0 of 1231 test files | test function | 0.0% | 0 of 5080 | advice, as before |
| G-21 | `test-without-assertion` | Python | 16.4% | 4.1% | 13 of 320 | 16.4% | 116 of 707 test files | test function | 11.2% | 731 of 6542 | advice, as before |
| G-21 | `test-without-assertion` | C# | 37.8% | 31.1% | 28 of 90 | 37.0% | 455 of 1231 test files | test function | 37.8% | 1919 of 5080 | advice, as before |
| G-21 | `rethrow-catch` | Python | 2.8% | 0.0% | 0 of 320 | 2.8% | 11 of 395 product files | catch clause | 2.7% | 20 of 746 | advice, as before |
| G-22 | `console` | C# | 0.5% | 0.0% | 0 of 90 | 0.5% | 2 of 412 product files | call | 0.0% | 4 of 8818 | advice, as before |
| G-22 | `log-only-catch` | C# | 0.7% | 0.0% | 0 of 90 | 0.7% | 3 of 412 product files | catch clause | 0.0% | 0 of 41 | advice, as before |
| G-23 | `suppression` | C# | 58.3% | 4.4% | 4 of 90 | 16.3% | 67 of 412 product files | suppression | 58.3% | 14 of 24 | fails, as before |
| G-24 | `class-methods` | C# | 5.3% | 6.7% | 6 of 90 | 5.3% | 22 of 412 product files | class | 4.5% | 23 of 510 | advice in C# |
| G-24 | `class-lines` | C# | 4.6% | 28.9% | 26 of 90 | 4.6% | 19 of 412 product files | class | 3.9% | 20 of 510 | advice in C# |
| G-24 | `interface-members` | C# | 6.8% | 1.1% | 1 of 90 | 1.2% | 5 of 412 product files | interface | 6.8% | 5 of 73 | advice |
| G-24 | `type-switch` | C# | 1.0% | 1.1% | 1 of 90 | 1.0% | 4 of 412 product files | function | 0.1% | 7 of 4941 | fails |
| G-25 | `cycle` | Python | 32.7% | 0.0% | 0 of 320 | 32.7% | 129 of 395 product files | file | 32.7% | 129 of 395 | advice in Python |
| G-25 | `cycle-grown` | Python | 0.0% | 1.6% | 5 of 320 | 0.0% | 0 of 395 product files | commit | the commit share | — | advice, as before |

How each verdict follows:
- **Advice, as before.** `unused-import`, `unused-binding`, `skipped-test`, `test-without-assertion`, `rethrow-catch`, `console`, `log-only-catch` and `cycle-grown` were advice in every language before 5.5.0, and stay so. A rate at or under 5% does not move one to failing; as for the new checks, that waits for a benchmark that shows it pays.
- **The C# design guardrails (G-24).** They fail in JavaScript, TypeScript and Python, and were advice in C# until C#'s own rates were on record. `type-switch` is at or under 5% on every share, so it now fails in C# as elsewhere. `class-methods` (6.7% of commits) and `class-lines` (28.9% of commits) stay advice in C#. `interface-members` flags 5 of the 73 C# interfaces, 6.8%, so by the rule of this record it is advice in C# (maintainer). All five are AutoMapper's fluent configuration interfaces (`IGlobalConfiguration` 37 members, `IMemberConfigurationExpression` 31, `IProfileExpression` 26, `IMappingExpressionBase` 25, `IProfileConfiguration` 21), which a builder API makes wide on purpose. Its files (1.2%) and commits (1.1%) are under 5%.
- **A Python import loop (G-25).** `cycle` flags 32.7% of Python product files at HEAD, most of them packages whose `__init__.py` imports submodules that import the package back. It stays advice in Python.
- **C# suppressions (G-23).** `suppression` fails a change in every language, and no level allows a new one. Its shares at HEAD count every unreasoned suppression already in the code: 14 of the 24 directives and attributes in the C# product files the parser can follow give no reason, and the 67 files are counted with the test files the check also reads. These shares were measured again at HEAD after `[UnconditionalSuppressMessage]`, the attribute .NET's trimming and AOT analyzers read, was counted as a suppression; it had been missed, which hid two in Serilog that give no reason. The units are fewer than the text holds: Newtonsoft.Json's product code has 48, and most of them sit in `#if` branches. The C# grammar cannot follow an `#if` that splits a declaration or an expression (an `out` variance kept under `#if HAVE_VARIANT_TYPE_PARAMETERS`, a call chosen by `#if NET6_0_OR_GREATER`), and 37 of Newtonsoft.Json's 243 product files were unanalyzed for it. The gate now reads such a file as the build that keeps the first branch of each conditional, which brings that to 26, and 17 of the 26 are unread only in the branches that build leaves out. A suppression in a left-out branch is still not read. The same holds for the 12.1% of JavaScript/TypeScript and 24.1% of Python product files, so the rule has never been judged at HEAD: the Python record set it by the share of commits that add one, and the candidate's own plan says it should fail if that share is small. The C# commit share is 4.4%, so it fails in C# as in the other languages. A suppression is what lets a change hide the gate's findings, so it is not moved to advice on the shares at HEAD alone; the maintainer may weigh that.

**C# measured again with `#if` read.** Every C# figure in the tables was measured again at the same commits once the gate read the first branch of each `#if` (see C# suppressions below), at HEAD and over the same 90 commits. The scored C# product files went from 394 to 412 and the test files from 1,227 to 1,231. No C# check moved across 5%. The largest move is `concrete-override`, whose unit share fell from 26.6% to 7.6%: the methods that can override grew from 237 to 303, and fewer of them override a concrete method; it stays advice. `repeated-type-switch` now reports on 1 of the 90 commits, so the C# commits a failing new check reports on went from 1 to 2.

## Limits

Thirteen thresholds belong to the new checks. Each takes its own value per level:

- **Strict** is the research's value, the one the shares above were measured at. Raising a limit until its check falls under 5% would cut the check by another route, and the rates are recorded as data, not used to cut checks.
- **Standard** is about a third looser.
- **Relaxed** is the median, across the calibration projects, of each project's 99th percentile of what the threshold measures, read from the HEAD pass with the threshold at its probe value. Where that median is below standard, relaxed is standard.

`class_groups` stays 1 at strict, because LCOM4 flags a class whose methods fall into more than one group. `surface_unused_percent`'s 99th percentile is 100, meaning a parameter whose interface is wholly unused. Relaxed stops at 99, so that case is still reported.

| Limit | Strict | Standard | Relaxed | Median 99th percentile | Projects measured |
|---|---|---|---|---|---|
| quality.function.conditions (also component, test) | 3 | 4 | 5 | 5 | 23 |
| quality.design.inheritance_depth | 5 | 7 | 7 | 2 | 18 |
| quality.design.class_groups | 1 | 2 | 9 | 9 | 18 |
| quality.design.surface_unused_percent | 80 | 87 | 99 | 100 | 5 |
| quality.comments.trivial_percent | 50 | 67 | 67 | 50 | 23 |
| quality.clones.short_copies | 3 | 4 | 4 | 3 | 22 |
| quality.names.short_name_span | 15 | 20 | 317 | 317 | 23 |
| quality.change.exports_added | 5 | 7 | 7 | 1 | 18 |
| quality.change.package_files | 3 | 4 | 4 | 1 | 8 |
| quality.change.untested_lines | 300 | 400 | 400 | 35 | 22 |
| quality.history.hot_percentile | 90 | 93 | 99 | 99 | 23 |
| quality.history.co_change_support | 3 | 4 | 5 | 5 | 23 |
| quality.history.co_change_confidence_percent | 90 | 93 | 99 | 100 | 23 |

Five of these were hard-coded in their modules before this record, and are now limits so that each level and a project's config can set them:
- `short_copies`, the third copy of `repeated-short-copy`;
- `trivial_percent`, Steidl et al.'s 0.5 in percent;
- `exports_added`;
- `package_files`;
- `untested_lines`.

A project's config may only tighten any of them, as for the other limits.

The history checks' three parameters were constants too, and are now limits under `quality.history`. Each is written so that a lower value reports more, like every other limit, so a project may only lower it:
- `hot_percentile` is the percentile of how often the project's files change that a file must reach to be hot. Strict 90 is the research's hottest tenth (Tornhill). A share of files, the research's form, would be stricter the higher it went, and a project could then loosen it by lowering it.
- `co_change_support` is the fewest commits two files must share, Zimmermann et al.'s 3 at strict.
- `co_change_confidence_percent` is the least share of a file's commits its partner must be in, their 0.9 as 90 at strict.

Their relaxed values follow the rule for the other limits, read from HEAD's last 1,000 commits of each of the 23 projects (commits of more than 30 files left out, as the checks do):
- `hot_percentile` measures a file's place among the project's files, so its 99th percentile is 99 by definition.
- For `co_change_support`, the measured items are the file pairs at a confidence of 0.9 or more. The median of the projects' 99th percentiles of their support is 5.
- For `co_change_confidence_percent`, the measured items are the pairs with a support of 3 or more. Every project's 99th percentile is 100, a partner in all of a file's commits, so relaxed stops at 99 to keep reporting that case.

`short_name_span`, the most lines a name of one or two characters may stay in scope (`scoped-short-name`), was a constant too, the 15 the follow-up record started from. It became a limit after this record was first written, when a check of the work against its request found a threshold with one value for every level. Its relaxed value is read from each project's product files at HEAD, every declared short name outside the allowed list measured: the projects' 99th percentiles run from 2 lines (AutoMapper) to 3,964 (click), where a module-level name stays in scope to the end of a long module, and their median is 317.

Two values are left as part of their check's definition, not made limits:
- a short name's length;
- the six-line window of a short copy.

## Planted cases

The follow-up record's plans name a third measure, the catch rate: how many planted cases of what a check is for it catches. `inject.mjs` plants them from `planted-js.mjs`, `planted-py.mjs` and `planted-cs.mjs`, with the helpers in `planted-kit.mjs`. They cover the follow-ups F-01 to F-25 and the restored class cohesion and flag argument checks. The two history checks G-27 and G-28 are covered too, since their plants need the same setup commits.

The run was `node benchmarks/quality/inject.mjs <project> --files 5 --only <the planted cases>`, with `--lang python` or `--lang csharp` for those corpora. It used 5 product files of each of the 23 projects, spread across the tree, and each case was planted once per file, from a clean HEAD. The column "Planted cases caught" in the results table above gives the totals. A dash means the check has no planted case.

How the cases are planted:
- **In the file.** Most cases are a few lines added to the target file, such as an override that only throws, or a boolean parameter that only picks a branch.
- **In new files beside it.** `sleep-in-test` gets a new test file, and `dependency-spread` gets four new modules that import one new package. C#'s `null-collection` gets a new file, because a C# file can only add its `using` at the top.
- **In two steps.** For `interface-widened`, `contract-changed`, `shared-code-changed` and `forbidden-import` (F-09), the case first commits what the change then breaks:
  - an interface that is later widened;
  - an export with an importer, later removed;
  - an export imported from two top-level folders, later edited;
  - a folder that a `forbid_imports` rule then names.
- **In the history.** `co-change` commits two new files together three times, then changes one alone. `hotspot` commits a file over the complexity limit until its revisions reach `hot_percentile`, then adds to it.
- **With a coverage report.** `uncovered-added-lines` adds a function and writes an `lcov.info` that marks its lines as never run. It is planted in every corpus, while its shares come from click alone.

Where a case does not fit the target, it is not planted there:
- the TypeScript-only cases (`interface-widened`, `speculative-interface`, `unused-interface-surface`, `concrete-override`) in a JavaScript file;
- `override-arity`, checked in JavaScript files only, in a TypeScript file;
- `env-read` in a module named as a config, settings file or entry point;
- `io-import-added` in a module that already imports I/O;
- `export-growth` in a Python module with `__all__`.

That is why some counts are below 60, 40 and 15.

`forbidden-import` is not a new check, so it has no row in the results table. Its plants were caught 60 of 60 times in JavaScript and TypeScript, 40 of 40 in Python and 15 of 15 in C#.

On these planted cases, every check caught every one. In C#, `Src/Newtonsoft.Json/Linq/JValue.cs` was one of the five targets, and the gate could not analyze it, which fails the change on its own. Its 13 single-file plants are left out of the C# counts.

What this shows is narrow: each check finds the plain form of what it is for, in real files of each language, with the rest of the gate running. Two things are out of its reach:
- **Misses on other forms.** A case is one shape of the smell, so this says little about other shapes. One that came up while writing the cases: `env-read` does not see `os.environ` through an aliased import (`import os as o`). The Python case uses the common `import os`.
- **The false alarm rate.** That is the shares above.

Two bugs in the planting were fixed during the run:
- `inject.mjs` had passed the repository's files from before the change to the gate. A file the change added was then missing from the import graph, so a JavaScript `forbidden-import` from a new file went unseen. `somi quality` passes the files from after the change, and `inject.mjs` now does too.
- The hotspot plant now commits until its file reaches the moving edge of the 1,000-commit window, rather than a count read once.

## Measured again

- **History window, merges counted.** The `hotspot` and `co-change` rows were first measured with merges left out of the 1,000 commits, so a history of many merges was read further back than 1,000 commits. The window now counts every commit, merges included, and a merge adds no files of its own. Both passes were run again on all 23 projects with the window corrected. Every other check gave the same counts of files and commits as before, and the history rows moved as follows:
  - `hotspot` at HEAD: 113 to 114 files in JavaScript/TypeScript, 44 to 40 in Python, 9 in C# both times. Of commits: 56 to 57 in Python, the others unchanged.
  - `co-change` at HEAD: 162 files in JavaScript/TypeScript both times, 60 to 47 in Python, 46 to 43 in C#. Of commits: 11 to 13 in Python, 7 to 8 in C#, 16 in JavaScript/TypeScript both times.

  Both checks are advice either way. The relaxed values of `co_change_support` and `co_change_confidence_percent` were read again on the corrected window and did not move: the medians are 5 and 100.

- **The spread of a package, split in two (2026-12-09).** The 23 projects are all libraries, and an application imports its framework or UI library from most of its files. Issue #87 reported the check failing a feature of several components on a project's own component library, and 5.5.1 made it advice. The check now splits its count by how many product files imported the package before the change. More than `change.package_files` of them is `established-dependency-spread`, advice: the project composes with the package directly. At most the limit is `dependency-spread`: the package is new, or the project kept it in a few files, and the change spreads it past that. A package that one of the repository's own `package.json` files names, outside a skipped folder such as a test fixture, is no longer counted as third-party, because the first run of the split found three of its four findings on packages of a monorepo's own workspace (`@excalidraw/history`, `@excalidraw/sloppy`, `@tanstack/solid-query`). The commits pass was run again on the 20 JavaScript, TypeScript and Python projects at the commits above, and on four applications at their default branch on 2026-12-09: outline@5666e92d0828, excalidraw@f50332d53b64 and hoppscotch@f690151d3f26 (TypeScript, React and Vue), and netbox@fe071ca244de (Python, Django). It used the same 30 and 40 recent commits. `calibrate-checks.mjs` names each spread finding again at the default limit, because under the probe the limit is 0 and every package imported anywhere before would count as established.

  | Corpus | Commits | Reported, new package or past a boundary | Reported, established package | Reported, either |
  |---|---|---|---|---|
  | JavaScript/TypeScript libraries | 359 | 0 (0.0%) | 1 (0.3%) | 1 (0.3%) |
  | JavaScript/TypeScript applications | 90 | 0 (0.0%) | 5 (5.6%) | 5 (5.6%) |
  | Python libraries | 320 | 1 (0.3%) | 0 (0.0%) | 1 (0.3%) |
  | Python application | 40 | 0 (0.0%) | 1 (2.5%) | 1 (2.5%) |

  The one commit reported as a new package is requests@561e4b6889f5, which adds `typing_extensions` to four modules. Before the workspace packages were left out, the libraries gave 1 of 359 and 1 of 320 either way, the counts of the rows above, so the run reproduces them. `dependency-spread` is at most 0.3% on every corpus, so it fails a change again, as its rows above say. `established-dependency-spread` is over 5% on the applications, so it is advice. The HEAD pass was not run again: from the empty tree no package was imported before, so every finding there is `dependency-spread`, and leaving out workspace packages can only lower the 1.9% and 2.5% above. The commits pass was run twice more on later forms of the check, the last of which reads each `package.json` outside a skipped folder, by its name before the change (and in a project also after it), and counts moved files at their old place. Every project gave the same commits each time.

- **Unit.** The first form of this record gave only the share of files, and said that share was the higher of the two. It is not always, as the results show. The share of units was then counted for every check on every corpus, in the same run as the history rows, and five checks moved from failing to advice on it.

## Not measured

- **The plan's own unit, where it needs the repository.** The checks named under "The shares" are counted in a wider unit than their plan names. Their share of the narrower unit is not on record.
- **The shares of files, product files only.** A check that reads test files has them in its count of flagged files, divided by product files. Its units are counted in product files only.

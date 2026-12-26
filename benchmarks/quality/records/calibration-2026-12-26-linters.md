# Calibration of the linters' default rules and of C++, 2026-12-26

The quality gate gains four linters, ESLint, Ruff, clang-tidy and Roslynator, each with a default config that ships with SoMi, and it reads C++. This record measures the default lint rules and the C++ checks on known-good code. It holds each default rule to the gate's standing rule: a rule may fail a change only where it flags at most 5%.

- **No rule set to error is over 5% on any share, so none had to become a warning.** The four configs are as they were before the measurement.
- **No C++ check that fails a change is over 5%, apart from `suppression`,** which is a policy and not a rate. No C++ rule changed.

## Corpus

The JavaScript/TypeScript, Python and C# projects are the 23 of [calibration-2026-12](calibration-2026-12.md), at the same commits. The five C++ projects are new. All are full clones.

| Corpus | Linter | Projects |
|---|---|---|
| JavaScript/TypeScript | ESLint | axios@4ee8d46fc463, date-fns@a9739fb3e538, eslint@34a8b1b978f0, express@43fca52d28a4, fastify@0b076ca595d1, immer@784c86bb234e, prettier@b57abac13217, TanStack Query@10123d9884db, svelte@ff7404cccd5f, vite@3e1a86e6c87a, vue core@7c8a0f704f6e, zustand@9fed2eb2f3af |
| Python | Ruff | attrs@9d9f94a043de, black@b4f1fcae4882, click@8abb77a8432e, flask@49943b5a9441, httpx@b5addb64f016, pytest@fc9a7ef678f6, requests@3c7baaa05ab4, rich@3a109ccdffe5 |
| C# | Roslynator | AutoMapper@9c31182a3eb9, Newtonsoft.Json@52fa3aef1f2c, serilog@43105b350953 |
| C++ | clang-tidy | fmt@ec3aa082b5df, googletest@784e0bed0964, leveldb@29465588d3df, re2@f8d59480c652, spdlog@c8143c8df9ba |

| Corpus | Product files | Test files | TypeScript product files | TypeScript test files | Recent commits |
|---|---|---|---|---|---|
| JavaScript/TypeScript | 4145 | 8702 | 2423 | 1738 | 360 |
| Python | 360 | 403 | — | — | 320 |
| C# | 448 | 1237 | — | — | 90 |
| C++ | 346 | 247 | — | — | 200 |

## Method

Each project was measured with `node benchmarks/quality/calibrate-linters.mjs <clone> --corpus js|py|cs|cpp --commits N`, on Linux with Node 26.2.0, the .NET SDK 10.0.116 and the pinned clang-tidy 23.1.8. The linters were ESLint 10.17.0 with typescript-eslint 8.77.0, Ruff 0.17.8 and Roslynator 5.1.0. Only SoMi's defaults were used, and no project's own config.

- **Files.** Every file the gate scores at HEAD is linted whole. A rule's share is the files it flags, once however many findings a file holds. Product files and test files are counted apart, because a rule that is quiet in one can be noisy in the other. The gate lints both.
- **TypeScript.** A `@typescript-eslint` rule reads TypeScript only, so it is divided by the TypeScript files.
- **Recent commits.** The last 30 non-merge commits that touched the language, and the last 40 for Python and C++, each scored by the gate against its parent. A rule's share is the commits it reports anything on, on an added line.
- **The corpus is the unit.** The projects of a language are read together, as in the earlier records.

**How a severity is set.** All three shares have to be at most 5% for a rule to be an error. That is needed and not enough: an error also has to point to code that is very likely wrong, such as a duplicate key or a comparison that is always false. A rule about style or readability is a warning however rarely it fires, because the [audit of 2026-12-17](audit-2026-12-17.md) found that a rule can fire rarely and still block good changes. So a low share below does not move a warning to an error.

## Each linter's share

A commit counts once here, however many rules report on it. The two middle columns are the highest share of any one rule.

| Linter | Corpus | Error rules | Highest share of an error rule | Highest share of a warning rule | Commits with an error | Commits with a warning |
|---|---|---|---|---|---|---|
| ESLint | JavaScript/TypeScript | 55 of 148 | 1.1% (`lint:eslint/no-extend-native`) | 8.2% (`lint:eslint/@typescript-eslint/no-empty-object-type`) | 1.9% (7 of 360) | 27.5% (99 of 360) |
| Ruff | Python | 93 of 234 | 2.0% (`lint:ruff/B015`) | 22.2% (`lint:ruff/RET505`) | 0.9% (3 of 320) | 13.1% (42 of 320) |
| Roslynator | C# | 8 of 91 | 0.0% | 4.7% (`lint:roslynator/RCS1211`) | 0.0% (0 of 90) | 2.2% (2 of 90) |
| clang-tidy | C++ | 14 of 65 | 0.0% | 10.5% (`lint:clang-tidy/modernize-use-using`) | 0.0% (0 of 200) | 5.5% (11 of 200) |

- **Errors are rare.** On the 970 recent commits of the 28 projects an error would have failed 10: seven in JavaScript and TypeScript, three in Python and none in C# or C++. The seven are all in test files, and six of them touch a built-in prototype on purpose: four in axios change `Object.prototype`, and one in axios and one in immer read `__proto__`.
- **21 warnings are over 5% on some share, so none of them may be an error.** Eight ESLint rules are (`no-else-return`, `no-param-reassign`, `no-promise-executor-return`, `no-shadow`, `no-var`, `object-shorthand`, and `no-empty-object-type` and `no-shadow` of typescript-eslint), eight of Ruff's (`A001`, `A002`, `PLR5501`, `PLW2901`, `RET504`, `RET505`, `SIM102`, `SIM300`) and five of clang-tidy's (`google-explicit-constructor`, `modernize-use-equals-delete`, `modernize-use-using`, `readability-else-after-return`, `readability-redundant-inline-specifier`). No Roslynator rule is.
- **A zero says little about a rare rule.** None of the 22 errors of Roslynator and clang-tidy fired, on 1,685 C# and 593 C++ files. That shows they raise no false alarms here, and not that they catch anything. That they can fire is for the tests with planted code to show, and those plant only some of the rules.
- **Prettier's test files are unusual code.** They are samples for a formatter, so four in five of the errors flagged in JavaScript and TypeScript test files are theirs, and ESLint could not read 1,629 of them, most of them Flow code. Files a linter cannot read are left out of the counts, as are 42 links in TanStack Query, which git gives as the text of a path.
- **clang-tidy sees no headers.** The gate gives it each file alone, so these are its shares as the gate runs it. With a compile database it would see more.

## The rules that fail a change

### ESLint, JavaScript/TypeScript

| Rule | Product files | Flagged | Test files | Flagged | Recent commits | Reported on |
|---|---|---|---|---|---|---|
| `lint:eslint/no-extend-native` | 0.0% | 0 of 4145 | 0.2% | 17 of 8702 | 1.1% | 4 of 360 |
| `lint:eslint/@typescript-eslint/prefer-namespace-keyword` | 0.0% | 0 of 2423 | 1.0% | 17 of 1738 | 0.0% | 0 of 360 |
| `lint:eslint/@typescript-eslint/no-non-null-asserted-optional-chain` | 0.0% | 0 of 2423 | 0.8% | 14 of 1738 | 0.0% | 0 of 360 |
| `lint:eslint/no-proto` | 0.0% | 0 of 4145 | 0.1% | 5 of 8702 | 0.6% | 2 of 360 |
| `lint:eslint/@typescript-eslint/no-extra-non-null-assertion` | 0.0% | 0 of 2423 | 0.5% | 9 of 1738 | 0.0% | 0 of 360 |
| `lint:eslint/@typescript-eslint/no-wrapper-object-types` | 0.2% | 5 of 2423 | 0.5% | 8 of 1738 | 0.0% | 0 of 360 |
| `lint:eslint/@typescript-eslint/no-unnecessary-type-constraint` | 0.2% | 6 of 2423 | 0.3% | 6 of 1738 | 0.0% | 0 of 360 |
| `lint:eslint/no-redeclare` | 0.0% | 1 of 4145 | 0.3% | 26 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/getter-return` | 0.0% | 2 of 4145 | 0.1% | 12 of 8702 | 0.3% | 1 of 360 |
| `lint:eslint/no-constant-binary-expression` | 0.0% | 0 of 4145 | 0.2% | 19 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-unsafe-optional-chaining` | 0.0% | 0 of 4145 | 0.2% | 17 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-self-compare` | 0.1% | 5 of 4145 | 0.1% | 6 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-empty-pattern` | 0.0% | 0 of 4145 | 0.1% | 10 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-setter-return` | 0.1% | 4 of 4145 | 0.0% | 2 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-dupe-keys` | 0.0% | 0 of 4145 | 0.1% | 8 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-with` | 0.0% | 0 of 4145 | 0.1% | 8 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/@typescript-eslint/no-duplicate-enum-values` | 0.1% | 2 of 2423 | 0.0% | 0 of 1738 | 0.0% | 0 of 360 |
| `lint:eslint/no-const-assign` | 0.0% | 0 of 4145 | 0.1% | 6 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/@typescript-eslint/no-misused-new` | 0.0% | 0 of 2423 | 0.1% | 1 of 1738 | 0.0% | 0 of 360 |
| `lint:eslint/no-sparse-arrays` | 0.0% | 0 of 4145 | 0.1% | 5 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-unused-labels` | 0.0% | 0 of 4145 | 0.1% | 5 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-shadow-restricted-names` | 0.0% | 2 of 4145 | 0.0% | 1 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/constructor-super` | 0.0% | 0 of 4145 | 0.0% | 4 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-dupe-class-members` | 0.0% | 0 of 4145 | 0.0% | 4 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-cond-assign` | 0.0% | 0 of 4145 | 0.0% | 3 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-eval` | 0.0% | 0 of 4145 | 0.0% | 3 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-func-assign` | 0.0% | 0 of 4145 | 0.0% | 3 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-loss-of-precision` | 0.0% | 0 of 4145 | 0.0% | 3 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-octal` | 0.0% | 0 of 4145 | 0.0% | 3 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-self-assign` | 0.0% | 0 of 4145 | 0.0% | 3 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-import-assign` | 0.0% | 0 of 4145 | 0.0% | 2 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-new-wrappers` | 0.0% | 0 of 4145 | 0.0% | 2 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-class-assign` | 0.0% | 0 of 4145 | 0.0% | 1 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-delete-var` | 0.0% | 0 of 4145 | 0.0% | 1 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-dupe-args` | 0.0% | 0 of 4145 | 0.0% | 1 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-global-assign` | 0.0% | 0 of 4145 | 0.0% | 1 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-invalid-regexp` | 0.0% | 0 of 4145 | 0.0% | 1 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-misleading-character-class` | 0.0% | 0 of 4145 | 0.0% | 1 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-this-before-super` | 0.0% | 0 of 4145 | 0.0% | 1 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-unsafe-finally` | 0.0% | 0 of 4145 | 0.0% | 1 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-unsafe-negation` | 0.0% | 0 of 4145 | 0.0% | 1 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/for-direction` | 0.0% | 0 of 4145 | 0.0% | 0 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-async-promise-executor` | 0.0% | 0 of 4145 | 0.0% | 0 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-caller` | 0.0% | 0 of 4145 | 0.0% | 0 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-compare-neg-zero` | 0.0% | 0 of 4145 | 0.0% | 0 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-duplicate-case` | 0.0% | 0 of 4145 | 0.0% | 0 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-empty-character-class` | 0.0% | 0 of 4145 | 0.0% | 0 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-ex-assign` | 0.0% | 0 of 4145 | 0.0% | 0 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-implied-eval` | 0.0% | 0 of 4145 | 0.0% | 0 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-iterator` | 0.0% | 0 of 4145 | 0.0% | 0 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-new-native-nonconstructor` | 0.0% | 0 of 4145 | 0.0% | 0 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-obj-calls` | 0.0% | 0 of 4145 | 0.0% | 0 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-useless-backreference` | 0.0% | 0 of 4145 | 0.0% | 0 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/use-isnan` | 0.0% | 0 of 4145 | 0.0% | 0 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/valid-typeof` | 0.0% | 0 of 4145 | 0.0% | 0 of 8702 | 0.0% | 0 of 360 |

### Ruff, Python

| Rule | Product files | Flagged | Test files | Flagged | Recent commits | Reported on |
|---|---|---|---|---|---|---|
| `lint:ruff/B015` | 0.3% | 1 of 360 | 2.0% | 8 of 403 | 0.3% | 1 of 320 |
| `lint:ruff/PLR0124` | 0.0% | 0 of 360 | 1.7% | 7 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F821` | 1.7% | 6 of 360 | 0.5% | 2 of 403 | 0.3% | 1 of 320 |
| `lint:ruff/E721` | 0.8% | 3 of 360 | 0.5% | 2 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F822` | 0.8% | 3 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/E711` | 0.0% | 0 of 360 | 0.7% | 3 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLE0704` | 0.6% | 2 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/B017` | 0.0% | 0 of 360 | 0.5% | 2 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F811` | 0.0% | 0 of 360 | 0.5% | 2 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLE0302` | 0.3% | 1 of 360 | 0.0% | 0 of 403 | 0.3% | 1 of 320 |
| `lint:ruff/PIE796` | 0.3% | 1 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLW0127` | 0.3% | 1 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLE0307` | 0.0% | 0 of 360 | 0.2% | 1 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLE0309` | 0.0% | 0 of 360 | 0.2% | 1 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/B002` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/B003` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/B005` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/B012` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/B016` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/B020` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/B021` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/B022` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/B025` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/B029` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/B030` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/B032` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/B033` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/B035` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/E713` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/E714` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F404` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F501` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F502` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F503` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F504` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F505` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F506` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F507` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F508` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F509` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F521` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F522` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F523` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F524` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F525` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F601` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F602` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F621` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F622` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F631` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F632` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F633` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F634` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F701` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F702` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F704` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F706` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F707` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F823` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F901` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PIE794` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLE0100` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLE0101` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLE0115` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLE0116` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLE0117` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLE0118` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLE0237` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLE0241` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLE0303` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLE0305` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLE0308` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLE0604` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLE0605` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLE0643` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLE1132` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLE1142` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLE1205` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLE1206` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLE1300` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLE1307` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLE1310` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLE1507` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLE1519` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLE1520` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLE1700` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLW0128` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLW0129` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLW0131` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLW0245` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLW0711` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLW1501` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/RUF016` | 0.0% | 0 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |

### Roslynator, C#

| Rule | Product files | Flagged | Test files | Flagged | Recent commits | Reported on |
|---|---|---|---|---|---|---|
| `lint:roslynator/RCS1044` | 0.0% | 0 of 448 | 0.0% | 0 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1166` | 0.0% | 0 of 448 | 0.0% | 0 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1172` | 0.0% | 0 of 448 | 0.0% | 0 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1193` | 0.0% | 0 of 448 | 0.0% | 0 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1200` | 0.0% | 0 of 448 | 0.0% | 0 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1210` | 0.0% | 0 of 448 | 0.0% | 0 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1215` | 0.0% | 0 of 448 | 0.0% | 0 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1229` | 0.0% | 0 of 448 | 0.0% | 0 of 1237 | 0.0% | 0 of 90 |

### clang-tidy, C++

| Rule | Product files | Flagged | Test files | Flagged | Recent commits | Reported on |
|---|---|---|---|---|---|---|
| `lint:clang-tidy/bugprone-chained-comparison` | 0.0% | 0 of 346 | 0.0% | 0 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/bugprone-copy-constructor-init` | 0.0% | 0 of 346 | 0.0% | 0 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/bugprone-copy-constructor-mutates-argument` | 0.0% | 0 of 346 | 0.0% | 0 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/bugprone-macro-repeated-side-effects` | 0.0% | 0 of 346 | 0.0% | 0 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/bugprone-multiple-statement-macro` | 0.0% | 0 of 346 | 0.0% | 0 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/bugprone-parent-virtual-call` | 0.0% | 0 of 346 | 0.0% | 0 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/bugprone-suspicious-missing-comma` | 0.0% | 0 of 346 | 0.0% | 0 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/bugprone-suspicious-semicolon` | 0.0% | 0 of 346 | 0.0% | 0 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/bugprone-terminating-continue` | 0.0% | 0 of 346 | 0.0% | 0 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/bugprone-undelegated-constructor` | 0.0% | 0 of 346 | 0.0% | 0 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/bugprone-unused-raii` | 0.0% | 0 of 346 | 0.0% | 0 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/bugprone-virtual-near-miss` | 0.0% | 0 of 346 | 0.0% | 0 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/misc-misleading-bidirectional` | 0.0% | 0 of 346 | 0.0% | 0 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/misc-misleading-identifier` | 0.0% | 0 of 346 | 0.0% | 0 of 247 | 0.0% | 0 of 200 |

## The rules that advise

The warnings that flagged anything, the highest share first. A default warning not listed here flagged nothing on its corpus.

### ESLint warnings, JavaScript/TypeScript

86 of 93 flagged something.

| Rule | Product files | Flagged | Test files | Flagged | Recent commits | Reported on |
|---|---|---|---|---|---|---|
| `lint:eslint/@typescript-eslint/no-empty-object-type` | 8.2% | 199 of 2423 | 3.4% | 59 of 1738 | 0.0% | 0 of 360 |
| `lint:eslint/no-promise-executor-return` | 0.4% | 16 of 4145 | 1.0% | 91 of 8702 | 6.7% | 24 of 360 |
| `lint:eslint/no-var` | 2.4% | 100 of 4145 | 4.3% | 370 of 8702 | 6.4% | 23 of 360 |
| `lint:eslint/no-shadow` | 6.3% | 262 of 4145 | 2.2% | 194 of 8702 | 4.7% | 17 of 360 |
| `lint:eslint/no-param-reassign` | 6.1% | 252 of 4145 | 0.3% | 26 of 8702 | 1.9% | 7 of 360 |
| `lint:eslint/@typescript-eslint/no-shadow` | 4.4% | 107 of 2423 | 5.5% | 96 of 1738 | 2.8% | 10 of 360 |
| `lint:eslint/object-shorthand` | 5.5% | 228 of 4145 | 1.3% | 110 of 8702 | 2.2% | 8 of 360 |
| `lint:eslint/no-else-return` | 5.1% | 212 of 4145 | 0.3% | 22 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/@typescript-eslint/no-unused-expressions` | 0.6% | 15 of 2423 | 4.9% | 86 of 1738 | 0.3% | 1 of 360 |
| `lint:eslint/@typescript-eslint/no-extraneous-class` | 0.2% | 4 of 2423 | 3.9% | 68 of 1738 | 0.3% | 1 of 360 |
| `lint:eslint/@typescript-eslint/no-invalid-void-type` | 1.8% | 43 of 2423 | 3.4% | 59 of 1738 | 1.4% | 5 of 360 |
| `lint:eslint/prefer-const` | 2.8% | 116 of 4145 | 1.9% | 167 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-unused-expressions` | 0.1% | 3 of 4145 | 2.5% | 214 of 8702 | 0.6% | 2 of 360 |
| `lint:eslint/@typescript-eslint/no-unsafe-function-type` | 2.4% | 59 of 2423 | 1.6% | 28 of 1738 | 0.6% | 2 of 360 |
| `lint:eslint/@typescript-eslint/prefer-for-of` | 2.3% | 56 of 2423 | 0.1% | 2 of 1738 | 0.8% | 3 of 360 |
| `lint:eslint/no-multi-assign` | 2.2% | 93 of 4145 | 0.4% | 39 of 8702 | 1.1% | 4 of 360 |
| `lint:eslint/@typescript-eslint/no-inferrable-types` | 2.1% | 50 of 2423 | 1.4% | 24 of 1738 | 0.6% | 2 of 360 |
| `lint:eslint/guard-for-in` | 1.7% | 71 of 4145 | 0.2% | 19 of 8702 | 0.6% | 2 of 360 |
| `lint:eslint/no-lonely-if` | 1.7% | 69 of 4145 | 0.0% | 3 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/@typescript-eslint/unified-signatures` | 1.2% | 30 of 2423 | 0.5% | 8 of 1738 | 0.3% | 1 of 360 |
| `lint:eslint/@typescript-eslint/consistent-type-assertions` | 0.1% | 2 of 2423 | 1.2% | 21 of 1738 | 0.3% | 1 of 360 |
| `lint:eslint/@typescript-eslint/no-dynamic-delete` | 1.0% | 25 of 2423 | 0.6% | 10 of 1738 | 0.6% | 2 of 360 |
| `lint:eslint/@typescript-eslint/no-useless-constructor` | 0.1% | 2 of 2423 | 0.9% | 16 of 1738 | 0.3% | 1 of 360 |
| `lint:eslint/@typescript-eslint/consistent-generic-constructors` | 0.9% | 22 of 2423 | 0.1% | 2 of 1738 | 0.0% | 0 of 360 |
| `lint:eslint/@typescript-eslint/prefer-function-type` | 0.9% | 21 of 2423 | 0.5% | 9 of 1738 | 0.0% | 0 of 360 |
| `lint:eslint/no-new` | 0.1% | 6 of 4145 | 0.7% | 65 of 8702 | 0.8% | 3 of 360 |
| `lint:eslint/no-new-func` | 0.3% | 11 of 4145 | 0.1% | 12 of 8702 | 0.8% | 3 of 360 |
| `lint:eslint/no-unassigned-vars` | 0.1% | 5 of 4145 | 0.4% | 31 of 8702 | 0.8% | 3 of 360 |
| `lint:eslint/no-useless-assignment` | 0.4% | 17 of 4145 | 0.5% | 41 of 8702 | 0.8% | 3 of 360 |
| `lint:eslint/no-undef-init` | 0.7% | 31 of 4145 | 0.0% | 3 of 8702 | 0.6% | 2 of 360 |
| `lint:eslint/prefer-object-spread` | 0.7% | 30 of 4145 | 0.4% | 33 of 8702 | 0.6% | 2 of 360 |
| `lint:eslint/no-constant-condition` | 0.0% | 0 of 4145 | 0.7% | 61 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-template-curly-in-string` | 0.0% | 1 of 4145 | 0.6% | 55 of 8702 | 0.6% | 2 of 360 |
| `lint:eslint/no-empty` | 0.0% | 0 of 4145 | 0.6% | 49 of 8702 | 0.3% | 1 of 360 |
| `lint:eslint/no-loop-func` | 0.6% | 23 of 4145 | 0.1% | 12 of 8702 | 0.6% | 2 of 360 |
| `lint:eslint/prefer-object-has-own` | 0.1% | 3 of 4145 | 0.2% | 16 of 8702 | 0.6% | 2 of 360 |
| `lint:eslint/prefer-rest-params` | 0.3% | 14 of 4145 | 0.1% | 6 of 8702 | 0.6% | 2 of 360 |
| `lint:eslint/symbol-description` | 0.2% | 7 of 4145 | 0.2% | 16 of 8702 | 0.6% | 2 of 360 |
| `lint:eslint/prefer-promise-reject-errors` | 0.0% | 0 of 4145 | 0.5% | 43 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/@typescript-eslint/no-this-alias` | 0.2% | 6 of 2423 | 0.5% | 8 of 1738 | 0.0% | 0 of 360 |
| `lint:eslint/no-useless-return` | 0.4% | 16 of 4145 | 0.1% | 11 of 8702 | 0.3% | 1 of 360 |
| `lint:eslint/eqeqeq` | 0.4% | 15 of 4145 | 0.2% | 18 of 8702 | 0.3% | 1 of 360 |
| `lint:eslint/no-lone-blocks` | 0.0% | 1 of 4145 | 0.3% | 29 of 8702 | 0.3% | 1 of 360 |
| `lint:eslint/@typescript-eslint/default-param-last` | 0.3% | 8 of 2423 | 0.3% | 5 of 1738 | 0.0% | 0 of 360 |
| `lint:eslint/@typescript-eslint/no-useless-empty-export` | 0.3% | 8 of 2423 | 0.0% | 0 of 1738 | 0.0% | 0 of 360 |
| `lint:eslint/no-useless-concat` | 0.0% | 2 of 4145 | 0.3% | 28 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/default-param-last` | 0.3% | 12 of 4145 | 0.0% | 4 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/@typescript-eslint/prefer-literal-enum-member` | 0.2% | 4 of 2423 | 0.1% | 1 of 1738 | 0.3% | 1 of 360 |
| `lint:eslint/no-case-declarations` | 0.2% | 10 of 4145 | 0.0% | 0 of 8702 | 0.3% | 1 of 360 |
| `lint:eslint/no-prototype-builtins` | 0.1% | 4 of 4145 | 0.1% | 5 of 8702 | 0.3% | 1 of 360 |
| `lint:eslint/no-sequences` | 0.0% | 2 of 4145 | 0.3% | 22 of 8702 | 0.3% | 1 of 360 |
| `lint:eslint/no-unneeded-ternary` | 0.1% | 6 of 4145 | 0.1% | 10 of 8702 | 0.3% | 1 of 360 |
| `lint:eslint/yoda` | 0.0% | 2 of 4145 | 0.0% | 3 of 8702 | 0.3% | 1 of 360 |
| `lint:eslint/block-scoped-var` | 0.3% | 11 of 4145 | 0.1% | 6 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/@typescript-eslint/adjacent-overload-signatures` | 0.0% | 0 of 2423 | 0.2% | 4 of 1738 | 0.0% | 0 of 360 |
| `lint:eslint/@typescript-eslint/no-unsafe-declaration-merging` | 0.1% | 2 of 2423 | 0.2% | 4 of 1738 | 0.0% | 0 of 360 |
| `lint:eslint/prefer-exponentiation-operator` | 0.2% | 8 of 4145 | 0.0% | 3 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-useless-escape` | 0.1% | 6 of 4145 | 0.2% | 16 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-return-assign` | 0.0% | 1 of 4145 | 0.2% | 15 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/array-callback-return` | 0.2% | 7 of 4145 | 0.1% | 10 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-unmodified-loop-condition` | 0.2% | 7 of 4145 | 0.0% | 2 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-labels` | 0.1% | 5 of 4145 | 0.1% | 12 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-useless-call` | 0.1% | 4 of 4145 | 0.0% | 3 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/operator-assignment` | 0.1% | 4 of 4145 | 0.1% | 5 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/prefer-spread` | 0.1% | 4 of 4145 | 0.0% | 3 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/@typescript-eslint/no-confusing-non-null-assertion` | 0.1% | 2 of 2423 | 0.0% | 0 of 1738 | 0.0% | 0 of 360 |
| `lint:eslint/@typescript-eslint/triple-slash-reference` | 0.1% | 2 of 2423 | 0.1% | 1 of 1738 | 0.0% | 0 of 360 |
| `lint:eslint/no-extra-label` | 0.0% | 0 of 4145 | 0.1% | 7 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-irregular-whitespace` | 0.0% | 0 of 4145 | 0.1% | 6 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-useless-computed-key` | 0.0% | 0 of 4145 | 0.1% | 6 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-useless-constructor` | 0.0% | 2 of 4145 | 0.1% | 6 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-extra-boolean-cast` | 0.0% | 0 of 4145 | 0.1% | 5 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-unreachable-loop` | 0.0% | 2 of 4145 | 0.1% | 5 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-useless-rename` | 0.0% | 0 of 4145 | 0.1% | 5 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/prefer-regex-literals` | 0.0% | 1 of 4145 | 0.0% | 4 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/@typescript-eslint/prefer-as-const` | 0.0% | 1 of 2423 | 0.0% | 0 of 1738 | 0.0% | 0 of 360 |
| `lint:eslint/no-fallthrough` | 0.0% | 1 of 4145 | 0.0% | 3 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-control-regex` | 0.0% | 1 of 4145 | 0.0% | 1 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-script-url` | 0.0% | 1 of 4145 | 0.0% | 1 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-octal-escape` | 0.0% | 0 of 4145 | 0.0% | 2 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-array-constructor` | 0.0% | 0 of 4145 | 0.0% | 1 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-constructor-return` | 0.0% | 0 of 4145 | 0.0% | 1 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-empty-static-block` | 0.0% | 0 of 4145 | 0.0% | 1 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-extra-bind` | 0.0% | 0 of 4145 | 0.0% | 1 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/no-object-constructor` | 0.0% | 0 of 4145 | 0.0% | 1 of 8702 | 0.0% | 0 of 360 |
| `lint:eslint/require-yield` | 0.0% | 0 of 4145 | 0.0% | 1 of 8702 | 0.0% | 0 of 360 |

### Ruff warnings, Python

66 of 141 flagged something.

| Rule | Product files | Flagged | Test files | Flagged | Recent commits | Reported on |
|---|---|---|---|---|---|---|
| `lint:ruff/RET505` | 22.2% | 80 of 360 | 3.0% | 12 of 403 | 1.3% | 4 of 320 |
| `lint:ruff/RET504` | 11.4% | 41 of 360 | 2.5% | 10 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/A002` | 11.1% | 40 of 360 | 5.2% | 21 of 403 | 1.9% | 6 of 320 |
| `lint:ruff/SIM102` | 10.8% | 39 of 360 | 0.0% | 0 of 403 | 0.3% | 1 of 320 |
| `lint:ruff/PLW2901` | 9.4% | 34 of 360 | 0.5% | 2 of 403 | 1.9% | 6 of 320 |
| `lint:ruff/A001` | 7.2% | 26 of 360 | 4.7% | 19 of 403 | 1.3% | 4 of 320 |
| `lint:ruff/SIM300` | 0.0% | 0 of 360 | 7.2% | 29 of 403 | 2.2% | 7 of 320 |
| `lint:ruff/PLR5501` | 5.6% | 20 of 360 | 0.2% | 1 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/RET503` | 4.7% | 17 of 360 | 0.5% | 2 of 403 | 0.3% | 1 of 320 |
| `lint:ruff/B028` | 4.2% | 15 of 360 | 1.2% | 5 of 403 | 0.9% | 3 of 320 |
| `lint:ruff/C408` | 1.9% | 7 of 360 | 4.0% | 16 of 403 | 0.3% | 1 of 320 |
| `lint:ruff/SIM103` | 3.3% | 12 of 360 | 0.0% | 0 of 403 | 0.3% | 1 of 320 |
| `lint:ruff/B011` | 1.9% | 7 of 360 | 3.2% | 13 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/RET506` | 2.8% | 10 of 360 | 0.2% | 1 of 403 | 0.9% | 3 of 320 |
| `lint:ruff/SIM115` | 2.8% | 10 of 360 | 0.7% | 3 of 403 | 0.9% | 3 of 320 |
| `lint:ruff/B018` | 2.2% | 8 of 360 | 2.7% | 11 of 403 | 0.9% | 3 of 320 |
| `lint:ruff/RUF005` | 2.5% | 9 of 360 | 0.5% | 2 of 403 | 0.6% | 2 of 320 |
| `lint:ruff/SIM114` | 2.5% | 9 of 360 | 0.2% | 1 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLC0414` | 2.2% | 8 of 360 | 0.2% | 1 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/S102` | 1.4% | 5 of 360 | 2.0% | 8 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/E741` | 1.9% | 7 of 360 | 0.0% | 0 of 403 | 0.6% | 2 of 320 |
| `lint:ruff/PLR1714` | 1.9% | 7 of 360 | 0.0% | 0 of 403 | 0.3% | 1 of 320 |
| `lint:ruff/RUF021` | 1.9% | 7 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/S307` | 1.9% | 7 of 360 | 0.7% | 3 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLC0105` | 1.7% | 6 of 360 | 0.0% | 0 of 403 | 0.3% | 1 of 320 |
| `lint:ruff/E712` | 0.0% | 0 of 360 | 1.5% | 6 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/UP028` | 1.4% | 5 of 360 | 0.2% | 1 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PIE790` | 0.3% | 1 of 360 | 1.2% | 5 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/SIM201` | 0.3% | 1 of 360 | 1.2% | 5 of 403 | 0.3% | 1 of 320 |
| `lint:ruff/B009` | 1.1% | 4 of 360 | 0.5% | 2 of 403 | 0.3% | 1 of 320 |
| `lint:ruff/B010` | 1.1% | 4 of 360 | 0.2% | 1 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/RET508` | 1.1% | 4 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/SIM118` | 1.1% | 4 of 360 | 1.0% | 4 of 403 | 0.6% | 2 of 320 |
| `lint:ruff/C416` | 0.8% | 3 of 360 | 0.7% | 3 of 403 | 0.3% | 1 of 320 |
| `lint:ruff/PIE810` | 0.8% | 3 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/RET507` | 0.8% | 3 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/SIM110` | 0.8% | 3 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/B004` | 0.6% | 2 of 360 | 0.2% | 1 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/C420` | 0.6% | 2 of 360 | 0.5% | 2 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F403` | 0.6% | 2 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/F541` | 0.6% | 2 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLR1704` | 0.6% | 2 of 360 | 0.0% | 0 of 403 | 0.3% | 1 of 320 |
| `lint:ruff/RET502` | 0.6% | 2 of 360 | 0.0% | 0 of 403 | 0.3% | 1 of 320 |
| `lint:ruff/SIM211` | 0.6% | 2 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/C405` | 0.3% | 1 of 360 | 0.5% | 2 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLR0133` | 0.0% | 0 of 360 | 0.5% | 2 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLR0402` | 0.3% | 1 of 360 | 0.5% | 2 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/SIM202` | 0.0% | 0 of 360 | 0.5% | 2 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/RUF013` | 0.0% | 0 of 360 | 0.2% | 1 of 403 | 0.3% | 1 of 320 |
| `lint:ruff/SIM101` | 0.3% | 1 of 360 | 0.0% | 0 of 403 | 0.3% | 1 of 320 |
| `lint:ruff/B023` | 0.3% | 1 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/B024` | 0.3% | 1 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/C415` | 0.3% | 1 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/FURB136` | 0.3% | 1 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/FURB167` | 0.3% | 1 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLW0120` | 0.3% | 1 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLW0602` | 0.3% | 1 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/RUF007` | 0.3% | 1 of 360 | 0.0% | 0 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/RUF015` | 0.3% | 1 of 360 | 0.2% | 1 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PIE807` | 0.0% | 0 of 360 | 0.2% | 1 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLC0205` | 0.0% | 0 of 360 | 0.2% | 1 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLC0206` | 0.0% | 0 of 360 | 0.2% | 1 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/PLR1711` | 0.0% | 0 of 360 | 0.2% | 1 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/RET501` | 0.0% | 0 of 360 | 0.2% | 1 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/RUF040` | 0.0% | 0 of 360 | 0.2% | 1 of 403 | 0.0% | 0 of 320 |
| `lint:ruff/SIM113` | 0.0% | 0 of 360 | 0.2% | 1 of 403 | 0.0% | 0 of 320 |

### Roslynator warnings, C#

59 of 83 flagged something.

| Rule | Product files | Flagged | Test files | Flagged | Recent commits | Reported on |
|---|---|---|---|---|---|---|
| `lint:roslynator/RCS1211` | 4.7% | 21 of 448 | 0.5% | 6 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1006` | 4.2% | 19 of 448 | 0.2% | 2 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1061` | 3.3% | 15 of 448 | 0.2% | 3 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1146` | 2.9% | 13 of 448 | 0.3% | 4 of 1237 | 1.1% | 1 of 90 |
| `lint:roslynator/RCS1079` | 0.4% | 2 of 448 | 2.0% | 25 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1134` | 1.6% | 7 of 448 | 0.1% | 1 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1180` | 1.6% | 7 of 448 | 0.0% | 0 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1058` | 1.3% | 6 of 448 | 0.5% | 6 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1171` | 1.3% | 6 of 448 | 0.1% | 1 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1074` | 0.2% | 1 of 448 | 1.3% | 16 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1212` | 0.0% | 0 of 448 | 1.3% | 16 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1073` | 1.1% | 5 of 448 | 0.0% | 0 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1128` | 1.1% | 5 of 448 | 0.1% | 1 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1168` | 1.1% | 5 of 448 | 0.1% | 1 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1157` | 0.2% | 1 of 448 | 0.0% | 0 of 1237 | 1.1% | 1 of 90 |
| `lint:roslynator/RCS1259` | 0.2% | 1 of 448 | 1.0% | 12 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1015` | 0.7% | 3 of 448 | 0.2% | 2 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1089` | 0.7% | 3 of 448 | 0.1% | 1 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1136` | 0.7% | 3 of 448 | 0.0% | 0 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1165` | 0.7% | 3 of 448 | 0.0% | 0 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1173` | 0.7% | 3 of 448 | 0.0% | 0 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1227` | 0.7% | 3 of 448 | 0.0% | 0 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1256` | 0.7% | 3 of 448 | 0.0% | 0 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1244` | 0.2% | 1 of 448 | 0.6% | 7 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1077` | 0.0% | 0 of 448 | 0.5% | 6 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1156` | 0.4% | 2 of 448 | 0.0% | 0 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1160` | 0.4% | 2 of 448 | 0.4% | 5 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1236` | 0.4% | 2 of 448 | 0.0% | 0 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1242` | 0.4% | 2 of 448 | 0.1% | 1 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1218` | 0.0% | 0 of 448 | 0.4% | 5 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1220` | 0.2% | 1 of 448 | 0.4% | 5 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1048` | 0.0% | 0 of 448 | 0.2% | 3 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1097` | 0.0% | 0 of 448 | 0.2% | 3 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1132` | 0.0% | 0 of 448 | 0.2% | 3 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1221` | 0.2% | 1 of 448 | 0.2% | 3 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1034` | 0.2% | 1 of 448 | 0.0% | 0 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1049` | 0.2% | 1 of 448 | 0.0% | 0 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1104` | 0.2% | 1 of 448 | 0.0% | 0 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1164` | 0.2% | 1 of 448 | 0.1% | 1 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1197` | 0.2% | 1 of 448 | 0.0% | 0 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1206` | 0.2% | 1 of 448 | 0.2% | 2 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1233` | 0.2% | 1 of 448 | 0.0% | 0 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1235` | 0.2% | 1 of 448 | 0.2% | 2 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1240` | 0.2% | 1 of 448 | 0.0% | 0 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1175` | 0.0% | 0 of 448 | 0.2% | 2 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1246` | 0.0% | 0 of 448 | 0.2% | 2 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1258` | 0.0% | 0 of 448 | 0.2% | 2 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1020` | 0.0% | 0 of 448 | 0.1% | 1 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1033` | 0.0% | 0 of 448 | 0.1% | 1 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1059` | 0.0% | 0 of 448 | 0.1% | 1 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1068` | 0.0% | 0 of 448 | 0.1% | 1 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1071` | 0.0% | 0 of 448 | 0.1% | 1 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1084` | 0.0% | 0 of 448 | 0.1% | 1 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1130` | 0.0% | 0 of 448 | 0.1% | 1 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1133` | 0.0% | 0 of 448 | 0.1% | 1 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1151` | 0.0% | 0 of 448 | 0.1% | 1 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1202` | 0.0% | 0 of 448 | 0.1% | 1 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1234` | 0.0% | 0 of 448 | 0.1% | 1 of 1237 | 0.0% | 0 of 90 |
| `lint:roslynator/RCS1257` | 0.0% | 0 of 448 | 0.1% | 1 of 1237 | 0.0% | 0 of 90 |

### clang-tidy warnings, C++

30 of 51 flagged something.

| Rule | Product files | Flagged | Test files | Flagged | Recent commits | Reported on |
|---|---|---|---|---|---|---|
| `lint:clang-tidy/modernize-use-using` | 8.1% | 28 of 346 | 10.5% | 26 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/modernize-use-equals-delete` | 9.2% | 32 of 346 | 9.3% | 23 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/google-explicit-constructor` | 7.8% | 27 of 346 | 7.3% | 18 of 247 | 2.0% | 4 of 200 |
| `lint:clang-tidy/readability-else-after-return` | 6.9% | 24 of 346 | 5.7% | 14 of 247 | 0.5% | 1 of 200 |
| `lint:clang-tidy/readability-redundant-inline-specifier` | 5.2% | 18 of 346 | 0.4% | 1 of 247 | 1.0% | 2 of 200 |
| `lint:clang-tidy/bugprone-macro-parentheses` | 4.0% | 14 of 346 | 2.0% | 5 of 247 | 0.5% | 1 of 200 |
| `lint:clang-tidy/google-readability-casting` | 2.6% | 9 of 346 | 1.6% | 4 of 247 | 1.5% | 3 of 200 |
| `lint:clang-tidy/readability-enum-initial-value` | 2.6% | 9 of 346 | 0.4% | 1 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/bugprone-switch-missing-default-case` | 1.7% | 6 of 346 | 2.4% | 6 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/readability-static-definition-in-anonymous-namespace` | 2.3% | 8 of 346 | 2.4% | 6 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/readability-redundant-access-specifiers` | 2.3% | 8 of 346 | 0.8% | 2 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/bugprone-std-namespace-modification` | 0.9% | 3 of 346 | 2.0% | 5 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/cppcoreguidelines-avoid-goto` | 2.0% | 7 of 346 | 0.0% | 0 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/performance-noexcept-move-constructor` | 2.0% | 7 of 346 | 1.2% | 3 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/cppcoreguidelines-prefer-member-initializer` | 1.7% | 6 of 346 | 1.2% | 3 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/google-build-using-namespace` | 1.7% | 6 of 346 | 0.8% | 2 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/readability-avoid-unconditional-preprocessor-if` | 0.6% | 2 of 346 | 1.2% | 3 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/readability-redundant-lambda-parameter-list` | 0.3% | 1 of 346 | 1.2% | 3 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/bugprone-reserved-identifier` | 1.2% | 4 of 346 | 0.0% | 0 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/bugprone-assignment-in-if-condition` | 0.9% | 3 of 346 | 0.0% | 0 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/misc-redundant-expression` | 0.9% | 3 of 346 | 0.0% | 0 of 247 | 0.5% | 1 of 200 |
| `lint:clang-tidy/readability-avoid-nested-conditional-operator` | 0.9% | 3 of 346 | 0.4% | 1 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/misc-anonymous-namespace-in-header` | 0.6% | 2 of 346 | 0.4% | 1 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/modernize-macro-to-enum` | 0.6% | 2 of 346 | 0.0% | 0 of 247 | 0.5% | 1 of 200 |
| `lint:clang-tidy/misc-new-delete-overloads` | 0.0% | 0 of 346 | 0.4% | 1 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/modernize-use-bool-literals` | 0.3% | 1 of 346 | 0.4% | 1 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/readability-avoid-const-params-in-decls` | 0.3% | 1 of 346 | 0.4% | 1 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/readability-const-return-type` | 0.0% | 0 of 346 | 0.4% | 1 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/google-global-names-in-headers` | 0.3% | 1 of 346 | 0.0% | 0 of 247 | 0.0% | 0 of 200 |
| `lint:clang-tidy/modernize-use-nullptr` | 0.3% | 1 of 346 | 0.0% | 0 of 247 | 0.0% | 0 of 200 |

## C++ in the gate's own checks

Measured with `calibrate-checks.mjs --corpus cpp --head --commits 40` and `calibrate.mjs --lang cpp --commits 40`. The gate scored 346 product files and 248 test files at HEAD, and 188 recent commits that touched C++: 40 per project and 28 in re2, as the script looks back at most 160 commits.

| Check | Language | Product files | Flagged | Units | Flagged units | Recent commits | Reported on | Highest project at HEAD | Highest project in commits | Verdict |
|---|---|---|---|---|---|---|---|---|---|---|
| `commented-out-code` | C++ | 2.0% | 7 of 346 | 0.1% | 12 of 10173 (comment block) | 0.0% | 0 of 188 | spdlog, 4.1% | — | fails |
| `unreachable-code` | C++ | 0.3% | 1 of 346 | 0.0% | 0 of 7377 (block with a jump) | 0.0% | 0 of 188 | fmt, 5.0% | — | fails |
| `identical-functions` | C++ | 0.0% | 0 of 346 | 0.0% | 0 of 5763 (function of 3 lines or more) | 0.0% | 0 of 188 | — | — | fails |
| `repeated-short-copy` | C++ | 2.9% | 10 of 346 | — | — | 0.5% | 1 of 188 | re2, 7.0% | googletest, 2.5% | fails |
| `no-test-change` | C++ | 0.0% | 0 of 346 | — | — | 0.5% | 1 of 188 | — | spdlog, 2.5% | fails |
| `identical-branches` | C++ | 1.2% | 4 of 346 | 0.4% | 6 of 1536 (branch chain) | 0.5% | 1 of 188 | re2, 2.3% | re2, 3.6% | advice |
| `broad-catch` | C++ | 0.9% | 3 of 346 | 16.7% | 3 of 18 (catch clause) | 0.0% | 0 of 188 | fmt, 5.0% | — | advice |
| `empty-catch` | C++ | 3.5% | 12 of 346 | — | — | 0.0% | 0 of 188 | fmt, 60.0% | — | advice |
| `condition-complexity` | C++ | 6.1% | 21 of 346 | 0.4% | 34 of 8092 (function) | 1.1% | 2 of 188 | re2, 20.9% | re2, 7.1% | advice |
| `nested-ternary` | C++ | 0.9% | 3 of 346 | 1.1% | 7 of 657 (conditional expression) | 0.0% | 0 of 188 | fmt, 5.0% | — | advice |
| `class-methods` | C++ | 7.8% | 27 of 346 | 2.8% | 43 of 1554 (class) | 3.7% | 7 of 188 | re2, 18.6% | fmt, 12.5% | advice |
| `class-lines` | C++ | 2.0% | 7 of 346 | 0.5% | 7 of 1554 (class) | 4.3% | 8 of 188 | fmt, 5.0% | leveldb, 10.0% | advice |
| `suppression` | C++ | 15.9% | 55 of 346 | — | — | 1.6% | 3 of 188 | googletest, 76.7% | googletest, 5.0% | fails, by policy |

Findings are counted in product and test files and divided by the product files, as in the earlier records, which can only raise a share. Units are counted in product files. A dash means the check has no unit counted for C++, or that no project had a finding.

- **The rules that fail stay as they are.** `commented-out-code`, `unreachable-code`, `identical-functions`, `repeated-short-copy` and `no-test-change` are at most 2.9% on every share of the C++ corpus. `repeated-short-copy` is over 5% in one project at HEAD, re2, with 3 of its 43 product files, and it reported on none of re2's commits. The one `unreachable-code` finding is a `return` after a `throw` in one of fmt's tests, which is why no product unit is flagged.
- **`class-methods` stays advice** at 7.8% of files. `class-lines` is at most 4.3% on the corpus, and it is over 5% of the recent commits of leveldb (10.0%) and fmt (7.5%), so it stays advice too: nothing here calls for making it stricter.
- **`suppression` fails by policy.** No level allows a new suppression without a reason, in any language. Its share at HEAD counts what is already there: googletest, and fmt's tests with their copy of it, hold 839 of the 849 findings, most of them a `NOLINT` that names no check. On recent commits it is 1.6%.
- **The function limits.** Of the 7,928 product functions, 2.3% are over the limit for cognitive complexity, 0.3% for nesting, 1.0% for lines and 0.7% for parameters.
- **The whole gate, without the linters,** fails 13 of the 111 recent commits that changed a product function (11.7%), close to the about 14% of the JavaScript, TypeScript and C# projects. One of the 13 is in a Python script of fmt's. Copies are in seven of them and complexity in seven.
- **Lines the parser cannot follow** are in 213 of the 594 files, mostly around macros. They are advice, and the rest of the file is scored.

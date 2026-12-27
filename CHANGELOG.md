# Changelog

All notable changes to `@skathio/somi` are documented here.

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) — versioning: [SemVer](https://semver.org/).

## [Unreleased]

### Changed

- **`needs_decision` in a staged run holds only what needs your yes.** A choice a builder made where the request was open now comes back under `warnings`.

### Fixed

- **A staged builder no longer runs the whole test suite.** One line of its brief still named the suite as the way to run tests, so a builder ran it and reported the next milestone's waiting tests as failures.
- **The security reviewer checks each header on a served file by itself.** A file sent as a download could pass its review without `X-Content-Type-Options: nosniff`.

## [6.1.0-beta.1] — 2026-12-26 — feat: the quality gate reads C++ and lints what it scores, and a tier takes an effort

**Beta.** It is not on npm: install it directly as a plugin. Nothing you configure or type is removed or renamed, but the gate now fails changes it passed before: C++ is scored, and lint errors count in every language it reads. To turn the linters off, set `quality.lint.enabled` to `false` in your global config.

### Added

- **The quality gate reads C++.** `.cpp`, `.cc`, `.cxx`, `.hpp`, `.hh`, `.hxx` and `.h` files are parsed with a vendored, hash-checked grammar (tree-sitter-cpp, MIT, from @vscode/tree-sitter-wasm 0.3.1). Each function, method, constructor, destructor, operator and lambda is held to the function limits under its qualified name, C++ files to the file limits, and copies are looked for among C++ files. Lines the parser cannot follow are `unanalyzed` advice, and the rest of the file is still scored. `.c` files stay uncovered.
- **Suppressions and existing rules read C++.** An added `NOLINT`, `NOLINTNEXTLINE`, `NOLINTBEGIN` or `#pragma GCC/clang diagnostic ignored` fails as `suppression` unless it names the check or warning and has a comment reason of 9 or more characters; in a benchmark every one fails. `_Pragma("GCC diagnostic ignored ...")` and its clang form are held to the same rule, in code and in a macro's definition, and an added `NOSONAR` is reported wherever it stands in a comment. `commented-out-code`, `unreachable-code` and `identical-functions` fail a C++ change as they do in other languages, and `identical-branches`, `broad-catch`, `empty-catch`, `condition-complexity` and `nested-ternary` advise. `class-methods` and `class-lines` are advice in C++, because its known-good projects go over 5% on them ([record](benchmarks/quality/records/calibration-2026-12-26-linters.md)).
- **The quality gate lints the code it scores.** ESLint (with typescript-eslint) lints JavaScript and TypeScript, Ruff Python, clang-tidy C++ and Roslynator C#, at commit, pull request and repo scope, each with a default config that ships with SoMi. For a change only findings on added lines are reported, as `lint:<linter>/<rule>` with file, line and message. An error fails and a warning is advice, and a default rule is an error only where it flagged at most 5% of known-good projects. A clang-tidy or .NET SDK that is missing is one `lint-unavailable` warning, and a linter that breaks is one `lint-failed` violation.
  - A comment that switches Ruff off is a `suppression` in every form Ruff obeys: `# noqa` in any letter case, and `# ruff: ignore[...]`, `disable[...]` and `file-ignore[...]`. One that names its rule counts as reasoned, except for a whole file.
  - ESLint (MIT), typescript-eslint (MIT), TypeScript (Apache-2.0), Ruff (MIT) and the Roslynator analyzers (Apache-2.0) ship in the plugin and are checked against pinned hashes. C# also needs a .NET SDK, 8 or later.
  - `somi linters` shows each linter's version, where it comes from and whether it can run here. `somi linters install` downloads clang-tidy (Apache-2.0 WITH LLVM-exception) from a pinned address and checks its SHA-256 before unpacking. The agent offers that once a session when a turn changed C++, and `somi setup` does in a repository with C++; `somi linters decline` stops the offer. Nothing is asked in CI.
  - `quality.lint.enabled` turns linting off, and `quality.lint.project_config` lists the folders whose repositories' own lint config is merged on top of SoMi's. Both count in the global config only: loading an ESLint config runs the repository's code, so a project's `quality.lint` is ignored and reported.
- **An effort for each tier.** A tier in `tiers.<host>` may be `{ "model": ..., "effort": ... }` as well as a model name, with either left out. Claude Code takes `low`, `medium`, `high`, `xhigh` and `max`, and Copilot also `none` and `minimal`; `somi doctor` names any other value, which is ignored. Workers and reviewers on Claude Code, each step of `/somi-deliver`, `somi launch` and `somi setup` use it. With none set nothing changes. A reviewer's effort comes only from the global config, and on Copilot a worker outside `/somi-deliver` keeps the session's.
- **`/somi-config` shows each tier's effort and the lint state**, `somi doctor` names an ignored effort and a linter that cannot run, and the hook that asks before SoMi's config is edited also asks for `lint` and `effort`, and for an edit that does not show which setting it is in.

- **`somi run` and `somi steps`.** `somi run` runs a check's commands strictly one after another and reports the exit codes. `somi steps <run id>` shows the time and tokens each step of a staged run took, on Claude Code.

### Changed

- **`/somi-deliver` splits work by rules, not by a number.** Each milestone needs a reason: size, a dependency, a different area, risk, or a stage you asked for. The limit of 8, past which a milestone was dropped without a word, is gone. A split that looks too small or too alike gets one second look, and what is still questioned comes back under `milestone_flags` ([how work is split](docs/workflows.md#how-work-is-split-into-milestones)).
- **A staged run stops before it builds** when the plan or the test writer finds that the request conflicts with itself or the project, and asks you.
- **What a builder needs you to know reaches you in full**, under `needs_decision`, `warnings` and `not_mine`, where a shortened summary could cut it off. `needs_decision` replaces `review_decisions`.
- **A gap in security that the second review of a staged run finds is open**, and the run ends as `needs-attention`. It used to be a note under a run that said `done`.
- **Staged runs repeat fewer tests.** Builders leave the whole suite to the check, and the final check adds only the milestone tests the suite does not cover. Long measurement jobs come back under `after_build`.

### Fixed

- **A changed file with a space in its name is checked.** Git ends such a name with a tab in a patch, so the quality gate at commit and pull request scope saw none of its lines, and a review signal could read them under the wrong name.

## [6.0.0] — 2026-12-17 — feat!: a lean /somi-deliver, a medium security reviewer by default, and a quality gate cut to the rules that pay

**Major — breaking.** `/somi-deliver` is rebuilt lean, the security reviewer runs on medium by default, the code-craft session-start hook is gone, three routes are merged into others, and the quality gate keeps only the rules a rule-by-rule audit found worth their cost. The cost and wall time of the staged workflow were several times plain SoMi's, and the research on agent harnesses favours fewer stages: tests stated up front, single-threaded writes, one clean-context review and a tier up on failure. The rules digest and `somi_pr` are unchanged, and so are what fires a review outside `/somi-deliver`, which reviewer each signal names, `MAX_PASSES` and what makes a finding blocking. The quality gate's cognitive complexity rules and limits are unchanged; on 1,010 recent commits of known-good projects, the commits it fails for any other reason went from 69 to 20. This ships only once the benchmark shows the lean workflow at most 0.55 times the 5.9.0 workflow's dollars and half its wall time on the medium set, with no more than 1 fewer strict success per 10 draws, and on a published record that shows no loss on the security tasks against 5.9.0. The dollar bar was half until the maintainer raised it after results, to keep the security review that every staged run now gets, which adds about 40k weighted tokens to each run; larger builds account for the rest of the cost over half.

### Breaking changes

- **`/somi-deliver` runs plan, tests, build, check, review, at most one fix, and a final check.** The plan is one agent on medium that also runs the suite once; one agent on medium that builds nothing writes every milestone's tests, a rule's cases in one table, and the build on medium makes them pass; the check passes only when every command exits 0, and the review plan comes from a relay of its own, so what the project's tests print cannot change it; a failed check, also after a build that left part of its work undone, gets one rebuild on high and one more check; the review runs exactly the reviewers `somi review --staged` names, which always include the security reviewer on its usual tier, since on security tasks a change whose names fired no signal went out unreviewed, and its report answers for the code review a test or schema signal asks for, as it does outside the workflow, while only a review of the very same tree answers for it; a Blocker or blocking Major gets one fix on medium, then the final check and one more review. The same fix adds a protection the security reviewer says the change lacks (`defence`, Major or Minor) when that alters nothing the request states; other Minor and Nit findings come back as notes. Each step runs at most once. These stages are removed, with everything only they used:
  - the scout, and check the handoff;
  - the frozen rule files and their keep, compare, audit, judge and repair stages;
  - the trace, and close open lines on high;
  - enumerate, harden, check decisions, check safe verdicts and apply defences;
  - check repro;
  - the architecture lens added to the reviewer's brief.
  - **Migration:** none. `/somi-pause` and `/somi-resume` keep working, and a checkpoint saved by 5.9.0 resumes at its next milestone.
- **The CLI subcommand `somi rules` is removed** (`--keep`, `--same`, `--audit`), with the library behind it, since only the frozen rules stage used it.
  - **Migration:** drop any script that calls it.
- **The security reviewer runs on medium by default, not high.** It runs on high when you ask for a security review, when the work is routed with `sensitive` true, when your own config or the project's sets `review.security_tier` to `high`, and for the re-review after a fix of a blocking boundary Major it found on medium. A project's config still cannot lower it.
  - **Migration:** to keep the 5.x behaviour, set `{ "review": { "security_tier": "high" } }` in your global config.
  - `somi_review` and `somi review` take `sensitive` (`--sensitive`) for work routed as sensitive: it puts a security reviewer the diff calls for on high and adds no reviewer, so what fires a review is unchanged. A review recorded without it, on medium, does not answer a sensitive request for the same change; one recorded with it does.
  - The security reviewer also looks for content that can run script on the service's own origin, files and streams left open after a client leaves, writes through a link already on disk, and input that passes the checks and fails later. Code that breaks a line of the request is a Major, so it is fixed and not left as a note, and a protection is never reported as such a break.
- **The code-craft rules are no longer injected at session start.** The `hooks/session-start/inject-craft.mjs` hook and its registration are removed. `somi_route` still names the `code-craft` skill for the build, debug, refactor and review routes, so routed work and every reviewer still get it. The rules digest and its session-start hook are unchanged.
- **The routes `discover`, `atlas` and `incident` are removed.** Requests for `discover` and `atlas` go to `answer`, and `incident` requests go to `debug`. `somi_route` given one of the old names as its `hint` returns the route it now goes to, with no error. Their role files are deleted.

### Fixed

These come from a rule-by-rule audit of the quality gate on 1,010 commits of known-good projects ([record](benchmarks/quality/records/audit-2026-12-17.md)). Each one stops a false alarm and keeps the defect the rule is there for.

- **A moved file counts as a changed file, not a new one.** Only the lines changed in the move are scored, so moving a file no longer fails `file-added-cognitive`, `clone` or `no-test-change`. A copied file is still scored as new, and so is a file moved out of a folder the gate skips, or out of the tests into product code, since its old version was never held to the product rules.
- **Generated files and test data are recognised.** A file is skipped when its header says it is generated and must not be edited. Files under `tests/data/` are skipped. A file under a `testing/` folder is read as a test.
- **`css-shorthand-override`** no longer fires on `border` after `border-radius`, `border-collapse` or `border-spacing`, which `border` does not reset. **`css-duplicate-selector`** leaves out a rule block that only sets custom properties.
- **`sleep-in-test`** fires only on a wait the test blocks on. It leaves out a timer whose handle is kept, a timer whose callback is not a promise's resolver, a zero delay, and type tests.
- **`bare-error`** fires only on the language's own error classes thrown with no arguments. A project's own error class carries its meaning in its name.
- **`degenerate-override`** leaves out an empty override that has a comment saying why. **`override-arity`** no longer fires on a JavaScript override that takes fewer parameters than its base.
- **`contract-changed`** no longer counts a name as removed when the module still offers it: re-exported (`export { a } from`, `export * from`), decorated, imported at the top of a Python module, or assigned at its top level.
- **`cycle`** no longer fires when a change puts a new file inside an import loop that was already there. An import that only adds an edge inside an existing loop is no longer reported at all; it was `cycle-grown` advice.
- **`clone` and `repeated-short-copy`** no longer fire when one edit is made across copies that were already there. A copy counts as already there only when it spans as many old lines as it has, and both of its ends sit where a copy between the same two files was before, so a new copy that replaces an old one, grows it, or is inserted alike into copies already there, still fails.
- **`suppression`** accepts a C# `#pragma warning disable` whose reason is a comment ending on the line just above it.
- **`unused-import`** honours a `# noqa` inside the parentheses of a multi-line Python import.

### Removed

The same audit removed the rules below: on the known-good commits they blocked or nagged good changes and caught no real defect. A config that still sets one of their limits loads as before and the key is ignored: `file.functions`, `change.package_files`, `change.test_ratio`, `change.test_files_added`, `names.short_name_span` (and the whole `names` group), `design.type_tests`, `design.class_groups`, `design.surface_unused_percent`, `history.co_change_support` and `history.co_change_confidence_percent`.

- **`interface-widened`**: every fire was an optional member added to a props, options or data type, the compatible way to grow a type; `degenerate-override` still catches a stub that only throws.
- **`shared-code-changed`**: a one-line fix to a shared helper failed it. Editing shared code is a reason to review, not a defect.
- **`null-collection`**: null meant "unknown" every time, and returning an empty list instead would be a bug.
- **`magic-number`**: the literal matched a constant of the file by coincidence.
- **`dependency-spread`** and **`established-dependency-spread`**: it fired on react and typing_extensions, with no real catch on record; the established form is composition, not coupling, by its own definition.
- **`io-import-added`**: it cannot tell a pure module from an adapter or a CLI, so a legitimate first I/O import failed with no fix.
- **`type-switch`** and **`repeated-type-switch`**: every fire was an AST visitor or a .NET numeric type, or `.type` matched in every function of an AST module.
- **`co-change`**: most fires involved docs, lockfiles or assets; the best were release version bumps.
- **`env-read`**: it fired on environments passed to child processes, defaults, scripts and config modules.
- **`concrete-override`**: ordinary polymorphism.
- **`single-use-indirection`**: it flagged well-named helpers, which the complexity limits ask agents to extract.
- **`class-cohesion`**: it flagged 29 to 33% of known-good classes.
- **`test-heavy-change`** and **`test-files-added`**: they fired on thorough regression tests and on a project's own test-file conventions.
- **`test-without-assertion`**: it missed Shouldly, assert helpers and `pytest.warns`.
- **`file-functions`**: it counted anonymous handlers as functions.
- **`scoped-short-name`**: it fired on more than half of known-good Python files.
- **`double-negative`**: its negated-if-with-else form flagged ordinary guard order.
- **`flag-argument`**: no real catch; keyword-only parameters already answer it.
- **`todo-added`**: it missed issue links on the next line.
- **`empty-function`**: it fired on a required dunder method and a deliberate test double.
- **`pass-through`**: it fired on accessors that wrap a private field.
- **`unused-interface-surface`**: it fired on data records, not behaviour contracts.
- **`speculative-interface`**: it fired on factory return types implemented by object literals.
- **`cycle-grown`**: in a tangled codebase nearly every new import is inside a loop (see Fixed, under `cycle`).
- **`hotspot` runs only at repo scope.** It describes the file, not the change, and fired on a two-line fix, so `somi quality --scope repo` reports it and a commit or a pull request no longer does. A commit or a pull request reads no history, so a shallow checkout no longer reports a `hotspot` skip there.

### Changed

The last stage of the same audit: rules that stay, moved to advice or given a narrower trigger. The cognitive complexity limits are unchanged.

- **`module-state`, `query-name-writes`, `css-ids`, `css-important` and `css-compound` are advice.** None of their fires on the known-good commits was a defect: a React external store, the reset of existing state, accumulator and cache idioms, the `#root` mount point and theme overrides. `css.nesting` still fails.
- **`css-important` says nothing inside `@media (prefers-reduced-motion: ...)`.** The reduced-motion reset is written with `!important`, and failing it failed the accessibility change SoMi's own checklist asks for.
- **A function fails from 6 parameters, not 5.** `function.params` is 5 (standard 6, relaxed 7); `component.params` stays 4. Every fire at 5 was a signature the author could not change, such as an interface's or an override's.
- **A test's parameters, options and conditions are not counted,** in any language: pytest fixtures and parametrize, xunit theories and test fakes taking named overrides. A config that still sets `test.params`, `test.options` or `test.conditions` loads, and the key is ignored.
- **An old function that crosses 60 lines is advice unless the change added more than 40 to it** (`growth.lines`). A new function over 60 lines still fails. All 9 false `lines` fires were an existing function crossing the limit by 1 to 9 lines.
- **`class-methods`, `class-lines` and `interface-members` fail only a class or interface the change creates over the limit.** An old one that crosses the limit, or grows while over it, is advice: the failing fires were a helper extracted into a class at 20 methods and a long-standing builder crossing 400 lines. In C# the class limits stay advice.
- **Narrower triggers for advice rules,** each from a false-alarm cause the audit named: `options` and `condition-complexity` leave tests alone; `query-name-writes` leaves out tests, a parameter the function fills and returns, and a cache it returns early once set; `identical-branches` leaves out arms that only `pass` and C# arms under different `#if` blocks; `unused-binding` keeps the parameters of a method overriding a base; `console` leaves out programs (`bin/`, `scripts/`, `tools/`, `.github/`, a shebang, `process.argv` or `__main__`); `log-only-catch` leaves out tests; `rethrow-catch` leaves out a rethrow before another handler of the same try; `explicit-any` leaves out `any` in a conditional type's `extends`, in a type parameter's constraint and in `.d.ts` files; `nested-ternary` leaves out a chain of ternaries and one in a call's arguments; `export-growth` leaves out a file the change created; and `unused-export` reports only an export whose naming line the change added.

## [5.9.0] — 2026-12-17 — feat: the history checks run in a shallow checkout that holds their window, and somi_quality reports which checks ran

**Minor — additive.** Closes #100. `hotspot` and `co-change` are advice, so a change 5.8.0 passed still passes; in a shallow checkout that holds their window they now report where 5.8.0 skipped them. The `reason` on each `check-skipped` warning and `somi_quality`'s `coverage` are new. No migration action required.

### Changed

- **`hotspot` and `co-change` run in a shallow checkout that holds their history window (#100).** The window is the last 1,000 commits back from the merge base, or from the head at repo scope, and a checkout is enough when none of them is a shallow boundary: 1,001 commits from the merge base, or a history that ends at its first commit. Whether it is enough comes from the commits the checkout holds, never from the depth it was fetched at. A window cut short still skips both checks, failing nothing, and the warning says how many commits it read and the `git fetch --deepen=<n>` that reaches at least the rest. A commit or tree in the window that git cannot read skips them too, never giving a partial result. A partial clone is skipped as before. [Hosts](docs/hosts.md#the-history-window) has a bounded fetch for CI and cloud agents.

### Added

- **Each `check-skipped` warning carries a `reason`:** `shallow`, `partial`, `no-history`, `unreadable` or `coverage-report`. **`somi_quality`'s result has `coverage: { complete, skipped: [{ check, reason, message }] }`,** listing each skipped check once. `ok`, `failures`, `scored` and the top-level `complete: false` of an empty comparison are unchanged, and a skipped check changes none of them.

## [5.8.0] — 2026-12-16 — feat: `somi-mcp` starts the MCP server straight from npm

**Minor — additive.** Closes #98. No migration action required.

### Added

- **The npm package has a `somi-mcp` command (#98),** which starts the same stdio MCP server the plugin runs. A repository's MCP settings can now start it with `npx`, with no plugin folder, inline script or npm cache path. The server, its tools and how it finds the project are unchanged, and so are the `somi` command and the plugin. A test packs the package and runs it through `npx` from an unrelated directory. [Hosts](docs/hosts.md#start-the-mcp-server-from-npm) has the settings. They start `npx` outside the checkout, because inside it a pull request's own `.npmrc` or `node_modules` could replace the tool that scores it, and a test runs them as documented in a checkout that tries.

## [5.7.0] — 2026-12-16 — feat: staged delivery reconciles rule-test repairs and stops only on unmet lines, the gate catches hidden conditions, and somi_quality takes a pull request's revisions

**Minor — additive.** Fixes #90, #91, #92 and #95. `somi rules --audit`, two failing gate checks against conditions hidden from the count, two advisory test-size checks, `somi_quality`'s `base` and `head`, and new result fields (`trace.notes`, `declined`, `milestones[].rules_file`, `compared`) are new. A change 5.6.1 passed can fail on `disguised-condition` or `single-item-chain`. `somi_quality` on a branch with nothing changed now says nothing was scored instead of that the code is within the limits. No migration action required.

Measured on the private benchmark against 5.6.1's code (5.6.0), 40 draws of medium tasks per staged recording. On the release candidate's last staged recording, `/somi-deliver` cost 0.92 times as much, met the strict standard on 18 draws against 17, ended done on 13 against 10, never stopped on a line it had met, and its own tests caught 85 of 85 seeded bugs against 83 of 85. It missed this release's size bar: test lines per product line came to 1.31 times 5.6.0's, against a bar of 0.8, on the rule tests, which hold about the same size as before. Tests outside the rule tests fell by more than half on every recording. The plain flow cost 0.97 times as much, within the strict bar, and missed its findings bar at 0.89 times. Against an agent with no SoMi, the plain flow met the strict standard on 10 draws against 1 at 2.01 times the cost, over its bar of 1.5, and `/somi-deliver` on 17 against 1 at 6.97 times the cost, within its bar of 10. Both passed every hidden test about as often as the agent alone: the strict standard measures what the gate holds code to.

### Changed

- **The rules stage checks a rule that holds for every kind in one test that loops over them,** and puts a limit's cases and a field's bad values in one table, a row each, not a test each. Each row gets its own setup, so that two rules the request gives no order between are never tested on the same input. On a recording without this, the rule files grew to about a quarter more lines than the last release's, from one test per kind, state and limit.
- **The rules stage names a file-wide constant for what it holds,** since no builder may rename it once the file is frozen. On a recording, a copied `const AT` stayed in every frozen rule file and drew 15 short-name warnings.
- **A staged run's result names each milestone's rule file** under `milestones[].rules_file`, not only the last one's.
- **`/somi-brief` hands work to `/somi-deliver` at about 400 changed lines or more, or when the request names stages,** and to plain SoMi below that. It no longer chooses deliver for several modules or many cases at a boundary: on one 180-line change the staged run took 24 minutes and wrote about nine test lines per product line.
- **A staged build meets the quality limits by restructuring.** Its prompt no longer puts the limits before "not refactoring on the way past". It says to extract a function or simplify a branch, and never to rewrite an expression into a form the gate's count does not see. Every build still runs the gate and fixes what it reports.
- **A staged run's later stages share one test file.** The trace, the close-open build, the defences and the review fixes add their tests to the file the first of them names, instead of each making a new one. The rules stage's locked file per milestone is unchanged.
- **The close-open build in `/somi-deliver` runs only when the trace's own tests fail.** The trace now returns `tests_command`, the command that runs only its test file. When it leaves a line open, a low-tier check, `check open lines`, runs that command once, and `close open lines` on the tier above runs only on a non-zero exit, a command that cannot run included. With no command, or with the tests passing, the lines stay open, the run ends `needs-attention` as before, and `trace.close_open_skipped` says why. In the 5.4.0 stage-spend record that build ran in 17 of 20 draws with strict successes unchanged.
- **Relay stages run at low effort.** Every check, the rule-file copy, `check repro`, each review plan and the shard runs pass `effort: 'low'`, which Copilot receives as `reasoningEffort`. Every stage that judges or writes, the reviewers included, runs at the session's effort.

### Added

- **`somi_quality` scores a pull request by its own revisions (#95).** A hosted review checks out the pull request's head detached, often with no default branch, and the gate's guess at the base compared the head with itself: Copilot code review called the tool and got an empty comparison. The tool takes `base` and `head`, and `somi quality` takes `--base` and `--head`, and both score what the head adds to their merge base. The result names the revisions compared and the files that changed, under `compared`. A revision the checkout lacks, or a merge base a shallow checkout cannot reach, is an error that says what to fetch. An empty comparison says `complete: false` and that it is not a pass, and one between named revisions fails. A documentation-only change still lists its files with nothing scored. Without revisions, the local defaults are unchanged. The tool stays read-only.
- **Two gate checks against conditions hidden from the count, which fail a change.** `disguised-condition` flags a list passed to `every(Boolean)` or `some(Boolean)`, which is `&&` or `||` written so `condition-complexity` does not see it. `single-item-chain` flags a one-item list that only feeds an array method, such as `[x.trim()].filter(f).join('')`. Both read JavaScript and TypeScript product code. Neither form appeared in 4,123 product files or 359 recent commits of the calibration projects ([the record](benchmarks/quality/records/calibration-2026-12-deliver.md)).
- **Two change-level checks on test size, as advice.** `test-heavy-change` flags a change that adds at least 20 product lines and more than `change.test_ratio` (3 / 4 / 6) times as many test lines. `test-files-added` flags one that makes more than `change.test_files_added` (2 / 3 / 5) new test files. Each reported on over 5% of the JavaScript and TypeScript corpus's recent commits, so each is advice. A project's config may only tighten either limit, and a value below 1 is ignored and reported.
- **`somi doctor` reports Claude Code's advisor.** On Claude Code the report has an `advisor` field: `advisorModel` from the user, project and local settings, the later file winning, or `disabled` under `CLAUDE_CODE_DISABLE_ADVISOR_TOOL=1`. With none set and a high-tier model above the session's, a warning suggests `/advisor` with that model. It never changes the verdict.
- **Deliver's post-build stages each get a leave-one-out test at every new model pin**, described in `docs/ARCHITECTURE.md` and `docs/BENCHMARK.md`. A security-facing stage is removed only on a record that shows no loss on the security tasks.

### Fixed

- **The rule audit no longer takes a page's `skip` for a turned-off test.** It had counted a `skip` of 0 or a list's `.skip(2)` in the data a test checks, and refused a stricter change as turning tests off. A skip on a test or its context (`test.skip`, `t.skip()`, `this.skip()`), and a `skip` or `todo` key with any value but one that is plainly off (`0`, `false`, `null`, `undefined`), still counts. A rule file its author repaired stays guarded even when its first copy failed: every later check fails closed instead of leaving it unchecked.
- **`somi rules --audit` exits 2 when it cannot judge a change** (run outside the repository, the snapshot or the rule file gone), and 1 only when it refuses one. A staged run audits such a file again at the next check: on a recorded run the check ran the audit from the wrong folder, and the run stopped with its code built.
- **A rule file whose tests still fail is audited again at the next check.** Failing tests are no verdict on a change to the file, but the audit counted them as one: on recorded runs the rule tests failed only because the milestone was not built yet, and the run stopped at its first milestone.
- **A staged run no longer stops on the trace's notes.** On a recording of 20 `/somi-deliver` runs, every entry the trace left open was a reading, a quality warning or a status note, and each one ended the run `needs-attention` although every hidden test passed. `open` now holds only request lines the code still does not meet, each with a failing test, and everything else comes back as `trace.notes`, which stops nothing.
- **A hardening defence declined for a reason no longer stops the run.** The builder lists a defence it did not build because it contradicts the request or is out of its scope under `declined`, which the result reports; one that needs your decision joins `needs_decision`. Only a defence it tried and could not build stops the run.
- **Hardening tests go through the commands the request names.** Three C# runs lost every test case to a hardening test that called the change's internal types and did not compile.
- **`/somi-deliver` no longer stops when a stage fixes a rule test it froze (#91, #92).** A fixture that did not render the label its assertions look for, or an assertion moved to the `aria-disabled` attribute a control actually sets, made `rules --same` fail every check after it. Now a changed rule file gets one audit per copy. The new `somi rules --audit` refuses a change that leaves fewer test cases or assertions, adds a skip mark (a `skip` or `todo` option included), holds a NUL byte, is not a regular file, or is too large to show the reviewer whole. The counts, the diff the judge reads and the copy kept all come from one read of the file. A fresh agent on medium judges the diff against the rules, the tests must pass, and only then is the copy renewed. A refusal stops the run as before, and the result says why.
- **One path for every change to a rule file in `/somi-deliver`.** The trace now corrects a rule test that pins a detail the request does not give, in place, instead of sending it back to its author and paying for a build after the trace. A rule-test author's repair, when a builder says a test is wrong, keeps the file's path. Both changes are audited at the next check, like any other.
- **Notes from finished work no longer bind the next (#92).** Closing a brief clears the ledger, constraints included, and its result lists every note it cleared; before, a "no other agents" note outlived its work and reached an unrelated staged run. The staged workflow also passes the ledger as notes that give way to the request and the user's own words.
- **Reviewers start no test run of their own (#91).** A reviewer's own test run, in the checkout where a coverage run was going, broke that run. Both reviewer agents and the workflow's last check now read the tests and the checks' results instead.
- **A benchmark gate no longer fails EF Core's generated files on their length (#90).** A migration designer file or model snapshot under `Migrations/` with its marker, attribute and base class, and nothing in it but EF's using lines, namespace, attributes, class and the one method EF writes, is scored for complexity only: its method length, repeated model configuration and EF's `#pragma warning disable 612, 618` no longer fail it, while logic hidden in it still meets the complexity limits. The result names such files under `generated`. A file that only carries a generated marker is still scored in full, and its findings carry `generated_claim: true`, so a pull request review can tell them apart from hand-written code. A project skips generated files on their marker, as before.

## [5.6.1] — 2026-12-14 — fix: somi_quality says it is read-only, so Copilot code review can call it

**Patch — fixes only.** No migration action required.

### Fixed

- **`somi_quality` carries `annotations.readOnlyHint: true`.** GitHub Copilot code review offers a repository's MCP tools only when they say they are read-only, so it dropped SoMi's server with "no allowed tools after filtering" and its review reported the SoMi check as incomplete. The hint is a promise, and a test now holds the tool to it: at every scope the gate leaves the working tree, the index, the refs and SoMi's own records as they were, because it scores a snapshot written through a temporary index. Only `somi_quality` carries the hint; the other six tools write SoMi's state and make no such claim. Part of #93: a direct `somi mcp` entry point for `npx` is an addition, and is left for a minor release.

## [5.6.0] — 2026-12-09 — feat: dependency-spread tells composition from coupling, and fails again

**Minor — additive.** The gate fails a change again for a third-party package spread past a boundary the project kept, and tells of a spread of a package the project already composes with as advice, in the new check `established-dependency-spread`. A change that 5.5.1 passed can fail on 5.6.0 when it spreads a new package, or an SDK kept behind an adapter, over more files than `change.package_files`. No migration action required.

### Changed

- **`dependency-spread` tells composition from coupling, and fails again.** A change that makes more files than `change.package_files` import one third-party package is now split by how the project used that package before. If more files than the limit already imported it, the project composes with it directly, as an application does with its framework or UI library, and the finding is `established-dependency-spread`, advice. Otherwise the package is new, or was kept in a few files such as an SDK behind an adapter, and the finding is `dependency-spread`, which fails a change again as it did in 5.5.0. A package that one of the repository's own `package.json` files names, such as a package of a monorepo's workspace, is the project's own code and is not counted: a `package.json` outside a skipped folder such as a test fixture, by the name it had before the change, or in a project also by its new name or as one the change adds with code in its folder. In a benchmark only names from before the change count, so a change cannot exempt a package by naming it. Files the change moves count as importers from before it, at their old place. Measured again on the 20 JavaScript, TypeScript and Python calibration projects and on four applications (outline, excalidraw, hoppscotch, netbox): `dependency-spread` reported on at most 0.3% of recent commits on any corpus, and `established-dependency-spread` on 5.6% of the applications'. The record is in `benchmarks/quality/records/calibration-2026-12.md`. Closes the rest of #87.

## [5.5.1] — 2026-12-09 — fix: dependency-spread advises, coverage reads a CRLF working tree, and PR text lists only its own findings

**Patch — fixes only.** No migration action required.

### Fixed

- **`dependency-spread` is advice, no longer a failing check.** It counts every file a change makes import a package, so a feature built from several components that each use the project's own UI library failed the gate as if each import were new coupling, and the only ways through were pass-through wrappers or merged files. It is still reported in the warnings, for a JavaScript, TypeScript or Python change that makes more than `change.package_files` files import one package. It stays advice until a check that tells composition with an established library from new coupling is built and measured. Which checks fail is still fixed in the code, not configuration.

- **`uncovered-added-lines` reads a report of a CRLF working tree.** Where git holds a file with LF line ends and checks it out with CRLF (`eol=crlf` or `core.autocrlf`), as on Windows, the check compared the two texts as they were and skipped a fresh report as of other files. Line ends alone no longer count as a difference. A working tree that differs in its text, a lone CR included, and a report older than its files are still skipped.

- **The pull request text lists only this change's findings.** `somi pr` and `somi_pr` listed every non-blocking finding in the project's review record under Open findings, so each pull request repeated findings from every earlier piece of work. They now list only the reviews of the branch's own base, the same reviews a later review pass counts as its earlier ones.

## [5.5.0] — 2026-12-08 — feat: 55 new quality gate checks from the code quality research, and a code-craft skill

**Minor — additive.** The quality gate is stricter in an additive way, as in 5.4.0: 30 new checks fail a change and 25 are advice. Each reports only on what a change added or touched, so code that was already there is not failed on day one. No migration action required.

### Added

- **55 quality gate checks from the 2026-12 code quality research.** They cover leftover and hasty code (`commented-out-code`, `todo-added`, `empty-function`, `unreachable-code`, `trivial-comment`), errors (`throw-literal`, `broad-catch`, `rethrow-loses-stack`, `lost-cause`, `bare-error`, `async-void`), copies (`identical-branches`, `identical-functions`, `repeated-short-copy`), types and expressions (`explicit-any`, `non-null-assertion`, `condition-complexity`, `nested-ternary`, `magic-number`, `mutable-default`, `null-collection`), names (`scoped-short-name`, `numbered-sibling-name`, `double-negative`, `query-name-writes`), tests (`trivial-assertion`, `sleep-in-test`, `no-test-change`, `uncovered-added-lines`), design (`inheritance-depth`, `degenerate-override`, `interface-widened`, `speculative-interface`, `contract-changed`, `override-arity`, `concrete-override`, `repeated-type-switch`, `module-state`, `shared-code-changed`, `unused-interface-surface`, `unused-private-member`, `base-names-derived`, `export-growth`, `single-use-indirection`, `env-read`, `dependency-spread`), history (`hotspot`, `co-change`) and stylesheets (`css-duplicate-property`, `css-duplicate-selector`, `css-empty-block`, `css-shorthand-override`). The three design checks 5.4.0 left out come back: `class-cohesion` (LCOM4) and `flag-argument` as advice, and dependency direction as `io-import-added`, a module with no I/O import gaining one, which fails a change. Each check was measured on the gate's 12 JavaScript and TypeScript, 8 Python and 3 C# calibration projects, in `benchmarks/quality/records/calibration-2026-12.md`. A check fails a change only when it flagged at most 5% of what it checks at HEAD, counted in its own unit (a catch clause, a function, an override) and in files, and of recent commits, on every corpus it applies to; every other check is advice, always reported and never failing. Which is which is fixed in the code, not configuration. Every check with a threshold has one value per level, strict the calibrated one, standard a third looser and relaxed near the 99th percentile of the calibration projects, and a project's config can only tighten it. The checks that read history read at most the last 1,000 commits, merges counted, and, on a shallow or missing history, say in the warnings that they were skipped and fail nothing. `uncovered-added-lines` runs only when the project has an `lcov.info` or `coverage.xml`, at its root or in a folder above a changed file, as a package of a monorepo writes it. The docs list every check with its languages and whether it fails or advises.

- **Checks that were there reach more languages.** The design guardrails read C#, a new Python import loop is reported, `unused-import` reads JavaScript and TypeScript, `unused-binding` reads Python and C#, the test and catch advice reads Python and C#, `quality.forbid_imports` holds Python and C# imports, and the `repo` report gives the share of product code in each complexity band. Each was measured in its new language, and where its rate there was over 5% it is advice in that language: the C# class and interface limits and a Python import loop.

- **A code-craft skill.** `library/skills/code-craft.md` lists the rules to follow while writing code that the gate cannot see: tests for each error path, no rerun-until-green, independent tests, one level per function, state with one owner, comments kept true. It never outranks the security floor: a defence at a trust boundary stays even when the task does not ask for it. Each rule cites the research entries it rests on, all verified or corrected against their sources. Nine ranked lines that pushed toward less code or were open to reading are left out, because on the benchmark they went with more copied code and fewer strict successes. A session-start hook of its own hands it to the model, so work done without a route follows it too, and the build, refactor, debug and review routes still hand it to the workers and reviewers they start. The digest itself is unchanged.

- **The benchmark record behind it.** Against 5.4.2 on the benchmark's 21 tasks, 5.5.0 had 38 strict successes against 34 at 1.05 times the cost, and a blind review against the skill's rules found about half a broken rule fewer per draw. The gate's own findings per changed line were 1.36 times 5.4.2's, over the 0.8 the upgrade bar allows, mostly tests without an assertion, unused exports and copied code, so 5.5.0 ships at the maintainer's decision. The figures are in `benchmarks/records/quality-5.5.0-2026-12-08.md`.

### Fixed

- **`log-only-catch` fires on C#.** A C# catch whose only statement logs, through `_logger.LogError(...)`, `Log.Error(...)` or `Console.WriteLine(...)`, with the logger name matched in any letter case, is reported as it is in JavaScript. C# calls are a different node, so the rule never saw them.

- **A C# `params` parameter is counted once.**

- **Suppressions the gate missed.** A new C# `#pragma warning disable`, `[SuppressMessage]` or `[UnconditionalSuppressMessage]` that gives no reason, a new `@SuppressWarnings`, and a new `# pylint: skip-file` each count as a suppression.

- **C# code split by `#if` is read.** The C# grammar cannot follow an `#if` that splits a declaration or an expression, such as an `out` kept under `#if` in a type parameter list, or one of two calls chosen by `#if` inside a `return`. Such a file was not analyzed at all wherever a change touched the unreadable lines, and Newtonsoft.Json has 37 of them among its 243 product files. The gate now also reads the build that keeps the first branch of every conditional, with every line where it was, and uses it when it leaves fewer lines unread. A change to a branch it leaves out is still reported as not analyzed. On Newtonsoft.Json at HEAD, 26 files stay unanalyzed, 17 of them only for their left-out branches.

- **The gate no longer slows down on long runs of spaces, stars or one repeated character.** Several new patterns took quadratic or worse time on such input, so one committed file or coverage report could run the gate to its timeout and fail every change. They now read their input once.

- **A deleted test is not a test the change touched.** `no-test-change` counted a test file the change deletes, so a large change that removed a test passed the rule. Only tests the change adds or edits count now.

## [5.4.3] — 2026-12-07 — fix: staged delivery guards its rule tests on Windows

**Patch — fixes only.** No migration action required.

### Fixed

- **`/somi-deliver` guards a milestone's rule tests in PowerShell too.** The staged workflow copied the rule test file aside with `cp` and compared it with `cmp`, through POSIX quoting and `$(git rev-parse ...)`, so on Windows PowerShell every comparison failed with `cmp` not found, and a protected test that had not changed failed its milestone and sent the build up a tier ([#82](https://github.com/skathio/somi/issues/82)). The workflow now runs `somi rules --keep` and `somi rules --same`, which copy and compare the file byte for byte in Node, at the place git names for the copy. A path with a space, a quote or a shell character goes as `--hex`, so one command runs the same in every shell. The guard still fails closed: a missing or unreadable copy, a deleted rule file or one changed byte exits 1, and the copy is only taken when the rule tests are written or repaired, never to make a changed file pass.

## [5.4.2] — 2026-12-04 — fix: the quality gate reads a change of any size

**Patch — fixes only.** No migration action required.

### Fixed

- **The quality gate reads a change of any size.** A change of about 900,000 lines stopped the gate with `spawnSync git ENOBUFS`, because the patch it reads to find the added lines went through a 32 MB output buffer. Git now writes the patch to a temporary file that the gate reads in 1 MB chunks, keeping only the file and hunk headers, so no buffer was raised and memory no longer grows with the patch.

- **Copy detection no longer slows down with the square of the change.** Once the patch could be read, a large change ran out of the gate's time instead: code repeated thousands of times made the copy finder check every place a piece of code occurs, and every copy against every other. It now stops at the places it keeps, finds an overlapping region by binary search, and looks up mirrored copies by file and line. On 60,000 changed lines the gate went from 120 to 9 seconds, and its findings are the same.

## [5.4.1] — 2026-12-03 — fix: `somi --help` answers

**Patch — fixes only.** No migration action required.

### Fixed

- **`somi --help` answers.** Agents that call the CLI ask it for its usage first, and `somi --help` was refused as an unknown command, while `somi <command> --help` was refused as an unknown option. Now `somi --help`, `-h` or `somi help` lists every command with its options and the exit codes, and `somi <command> --help` or `somi help <command>` shows that one command. Neither runs the command or needs a repository. A help flag after `--` belongs to the request, and after `somi launch <host>` it still goes to the host. An unknown command is still refused with exit 64, and the refusal now points at `somi --help`.

## [5.4.0] — 2026-12-02 — feat: design guardrails in the quality gate, pause and resume, a cheaper `/somi-deliver`, and the user docs on their own site

**Minor — additive.** Two commands are new, `/somi-pause` and `/somi-resume`; agents, skills and the MCP tools are unchanged. The quality gate is stricter in one place: a change may not take a class over 20 methods or 400 lines of code, an interface over 15 members, or take a switch that tests a value's type past 2 branches. Code already over one of these limits only warns when a change makes it bigger. No migration action required.

### Added

- **`/somi-pause` and `/somi-resume`.** Pause stops the work in flight at its next safe point, so a session can be closed without waiting for a long run and picked up the next day. A running `/somi-deliver` finishes the milestone it is building, stops before the next one or before its final checks, and returns a checkpoint of its plan and finished milestones; it reads the pause from the check it already runs after each milestone, so a run nobody pauses costs no extra agent. The conversation starts no new work and lets the agents it started finish theirs, then saves the checkpoint and a note on where the work stands with the new `somi pause` command. `/somi-resume`, in the same session reopened or a new one, marks the pause resumed and starts `/somi-deliver` again at its next milestone, without scouting or planning again, on the models the config names then; the checkpoint stays on disk until the workflow has started, so a failed start can be tried again. A session that starts while work is paused says so, and `somi resume --clear` drops a pause. While work is paused, the end-of-turn quality gate and review check wait, and `/somi-deliver` does not start; the pull request text is refused as before. Both host CLIs already have a `/resume` of their own, so SoMi's commands carry its prefix.

- **A docs site.** The user guides are published at https://skathio.github.io/somi/docs/: getting started, workflows, commands, configuration, the differences between hosts, shards, and sandbox and trust, next to the architecture, benchmark and migration pages. They are built from `docs/` as it is on GitHub by hashira's Pages flow: `site.yml` calls hashira's `pages-site.yml`, which builds the overview page, adds the docs under it on the same Pages site as `.github/pages.json` describes them, and deploys both with one approval. The overview page's header and the org homepage tile link them, and the README links each guide in place of its long sections. CI builds the page and the docs on every pull request through hashira's build-only `pages-build`, the same build with read-only grants, so Dependabot and fork pull requests run it too, and a release builds them once, before anything is published, and deploys that build after: a release whose page or docs do not build stops before anything is published.

- **Design guardrails in the quality gate.** Four checks on the shape of product code in JavaScript, TypeScript and Python: a class may have at most 20 methods and 400 lines of code, an interface, object type or abstract class at most 15 members, and a switch or if/else-if chain may test a value's type in at most 2 branches. Each limit fires on at most 5% of what it checks in the gate's twelve known-good calibration projects, so it catches the outliers and leaves ordinary code alone; class cohesion, dependency direction and flag arguments fired too often there and are not checked. A class, interface or switch that was already over its limit only warns, and only when a change makes it bigger; each is matched to its old version by where it was, so lines added above it do not make it new. The limits are under `quality.design`, the standard and relaxed levels loosen them, and a project's config can only tighten them.

### Changed

- **`/somi-deliver` costs less.** The trace and the hardening's decisions run on medium instead of high, the first review runs beside the hardening's list of places, the hardening's two checks run together, and every reviewer also reads the change through the architecture lens. On the benchmark's medium tasks, this release as published cost 0.88 times as much per draw as the earlier `/somi-deliver` the benchmark pins, from before 5.3 (90% interval 0.78–0.98), took as long (1.01 times, 0.91–1.12), and met the strict standard on 19 draws against 17. The three changes alone, applied to that earlier version, cost 0.71 times as much (0.59–0.84): the release keeps most of the high tier's saving, but gives part of it back to the step 5.3 added, which builds an unmet request line again on high and ran in 17 of the 20 draws, and to plans that split the work into more milestones.

- **CI/CD moved to hashira v3.** `ci.yml`, `publish.yml` and `site.yml` pin hashira's workflows and actions at `v3` instead of `v2`, and drop `library_ref`, which v3 removed. Pull requests now also run hashira's `quality-gate` job, SoMi's own quality check at its default `strict` level, on what they change. Releasing is unchanged: run `publish.yml` with a `bump`.
- **The overview page's header is the shared skathio header.** It is hashira's `<site-nav>`, with the same brand, section links, Docs link, link back to the skathio homepage and theme toggle as the other skathio project pages, and Present beside them. The docs header lists the same links. The theme now steps through auto, light and dark and is stored under the same key as the docs, so the page and the docs open in one theme; a light or dark theme picked on the page before this change is carried over. The header marks the section in view.
- **A release's page build is kept seven days, not one.** The `site-build` job in `publish.yml` sets hashira's `artifact_retention_days: 7`, and the `npm-tarball` artifact `publish` also needs is kept seven days instead of five, so `publish` can be approved up to seven days after the build and the release still deploys the page it checked. An approval later than that still fails `publish` before anything reaches npm.

## [5.3.1] — 2026-11-23 — fix: EF Core migration designer files no longer fail the quality gate

**Patch — fixes only.** No migration action required.

### Fixed

- **EF Core migration designer files no longer fail the quality gate.** The gate skipped a file marked `@generated` or `Code generated … DO NOT EDIT`, but not the .NET marker `<auto-generated`, which EF Core writes atop every `*.Designer.cs` and model snapshot, so a new migration blocked its pull request. Such a file is now skipped and reported as generated in a project. A benchmark still scores it, as it does every skipped file.

## [5.3.0] — 2026-11-22 — feat: `/somi-brief` writes a brief before the build, and a review no longer stops a run on what you asked for

### Added

- **`/somi-brief`, a brief before the build.** Type `/somi-brief` with a feature or an improvement, and SoMi reads the code, asks you only what the code cannot settle and what would be expensive to get wrong, and writes a brief: the goal in your words, numbered testable requirements, the decisions made, what is out of scope, the project's conventions, acceptance checks, trust boundaries, and whether `/somi-deliver` or plain SoMi should build it. Once you approve it, it is saved to `.somi/brief.md` through the new `somi_brief` tool or `somi brief`, which refuse a brief that still has open questions or no numbered requirements, and its decisions go to the ledger. A brief the repository ships, committed or behind a link or a submodule at `.somi`, is never built from, saved over or deleted. `/somi-deliver` typed with nothing after it builds the open brief, with its requirements as the request's numbered lines; plain SoMi is told a brief is open and builds against it. `somi status` names it. A host now lists seven commands and SoMi seven tools.

### Changed

- **`/somi-deliver` finishes more of what it starts.** A request line the trace could not meet gets one build on the tier above, with a failing test for each line, and counts as met only when that build left nothing and the checks pass. A Blocker or Major that the last review still finds gets one round of fixes, each with a test, and one more review, instead of going back to the session to fix. Each is one attempt, so a run cannot loop, and what survives goes to you as before. Started on a brief, the brief's goal, conventions, acceptance checks, boundaries and out-of-scope list reach the stages that use them, and its files and test command reach the scout as facts; the checks still run the command the scout found. The result adds `review_fixes`, `review_fixes_left`, `trace.closed_open`, `trace.unchecked` and `brief`. A staged call with an empty request no longer starts the workflow. These have not had a benchmark run yet.

### Fixed

- **A review no longer stops a run on behaviour the user asked for.** Reviewers never saw the request, so a security reviewer graded what a ticket required as a hole: "only the actor root may run these commands" became a Major for trusting the actor's name, and the run stopped to ask. On a benchmark that stopped 3 of 18 large runs, one of them with every hidden test passing. The reviewer's brief now names a file with the user's own messages, and a finding that objects to behaviour the user asked for can quote them in `objects_to_requested`. A confirmed Major whose quote SoMi finds in what the user typed, 16 characters or more, goes back as one of `decisions` for the user and does not block the change or its pull request. `/somi-deliver` does the same in its own review: such a Major gets no fix round and comes back in `review_decisions`. There too only the words the user typed count, never the request the session wrote or a brief. A Blocker still blocks, a quote the user never typed changes nothing, a reviewer cannot mark a finding requested itself, and with no session id from the host no words count. A finding whose own claim or evidence says something is missing, unchanged or absent never moves, whatever it quotes: on the first benchmark run reviewers quoted the request on work not built yet, which would have skipped the fix the request needs. Pull request text marks such a finding as the user's decision, with the words it quotes. On the benchmark's three large deliver tasks, `/somi-deliver` solved 10 of 11 draws with no run stopped by a review, against 6 of 9 before, three of those stopped by one; the miss failed the strict type check. No reviewer quoted the request on a finding that should move, so the decision path itself has not fired on a real run yet.
- **A milestone that passes its checks but leaves part of its own scope no longer ends the run.** In `deliver-stages`, the builder listing a part of its own milestone as undone stopped every later milestone, even with the checks green. On a benchmark run that left four of six milestones unbuilt. Now the next attempt gets those parts to finish, and keeps what was built. What is still left after that stops the run, as before.

## [5.2.0] — 2026-11-18 — feat: the gate reads Python, the rules learn the boundary lessons, and `/somi-deliver` builds in milestones

**Minor.** Commands, agents and the MCP tools keep their names. The quality gate is stricter in four places a change could pass before: a TypeScript cast that switches the checker off, a focused test or `debugger`, a function over a limit that grows by more than 10 cognitive points or 40 lines, and a new import loop. A staged run's result names its climb `climbs_on_failed_check` instead of `escalation`. No migration action required.

On the registered small recording ([record](benchmarks/records/registered-small-security-medium-2026-11-18.md)), six draws per task and arm, plain SoMi with `review.security_tier: medium` solved 89 of 96 draws against bare's 73, at 1.36 times bare's cost per solved task, and `decide` says it ships. With the security reviewer on its default, high, the same build cost 1.85 times bare and did not ship ([record](benchmarks/records/registered-small-2026-11-18.md)); the default stays high.

Measured against a bare agent on Sonnet at 2–3 draws per task ([records](benchmarks/records/deliver-vs-somi5-vs-bare-2026-11-18.md)): plain SoMi had 35 strict successes of 48 small draws against 23, 16 of 30 medium against 9, and 6 of 16 large against 0, at 1.54, 1.93 and 1.73 times bare's cost per solved task. `/somi-deliver` had 26 of 30 medium and 10 of 16 large, at about three times plain SoMi's cost per strict success, and on small tasks it did no better than plain SoMi. These medium and large figures are smoke recordings; those segments have not had their registered recording.

### Added

- **The security reviewer's tier, on its own.** `review.security_tier` in your own config may be `medium`, so a change with a security signal is reviewed on the medium tier's model while the high tier stays for work that climbs to it. The default stays `high`. A project's config may set it back to `high` but never lower it, and a security review the user asks for always runs on high. A session cannot put a medium reviewer back on high by itself. On the benchmark, medium cost 17–19% less per draw, but solved 40 of 48 small draws against high's 47, with the loss on tasks the reviewer read ([record](benchmarks/records/security-tier-2026-11-17.md)), so the default stays high.
- **Two gaps the independent review found, closed in the gate.** In TypeScript product code, a cast that switches the type checker off (`as any`, `as never`, `<any>`, or a double cast through `unknown` or `any`) now fails: well-kept projects added one in 2 of 126 recent commits. In Python, an import nothing in its file uses is advised as `unused-import`, except where a string names it, it is marked `noqa`, or the file is a package's `__init__.py`.
- **Reviewers look for design the gate cannot see.** When a review runs, both reviewers now look for new code that writes past the layer that owns the data, and for a second copy of logic the codebase keeps in one place. What starts a review is unchanged: a trigger on change size was tried and dropped, because on the benchmark it added cost and changed no reviewer's grade.
- **A looser quality gate, by name.** `quality.level` in your own config picks `strict`, the default and the calibrated one, `standard`, or `relaxed`, instead of setting limits one by one. Each level only loosens, a single limit you set still applies after it, and no level allows a new suppression or a debugger left behind. A project's config may only make the level stricter, a benchmark always scores at strict, and the pull request text says when a change passed at a looser level. Review triggers and the security reviewer do not depend on the level.
- **SoMi's commands from the chat.** `/somi doctor`, `/somi check --full`, `/somi slot --list` and the rest are answered with the exact command to run, so a user never needs the terminal; `/somi help` lists them. Only a verb and its own options count, each value a plain word, so "check the login page" is still routed as a request and nothing typed reaches the shell as anything but an argument. A command that changes the setup or SoMi's state, such as `setup`, `init`, `migrate` or connecting a plugin, runs only after the user says yes. `quality`, `review` and `pr` go to their tools, and `launch` is handed to the user for a terminal of their own.
- **Near-miss copies, and copies in C#.** A copy with a line changed or inserted is now found, as well as an exact or renamed one. On five projects, near copies of real functions were caught 75 times out of 89, against 12 before. Copies are looked for within each language family, so C# copies are found too.
- **Import coupling for JavaScript and TypeScript.** A change that closes a new import loop fails. A change that adds an import inside a loop that already exists is advised as `cycle-grown`. Type-only imports do not count, and a renamed file keeps its place in a loop. `quality.forbid_imports` in the config lists folders that may not import others, such as `{ "from": "src/ui/", "to": "src/db/" }`; a project may add rules but not remove the user's, and a test file is held to them too. Imports through the path aliases of the root `tsconfig.json` or `jsconfig.json` are followed like relative ones. Also advised: a file that imports more than 15 modules, and an added export that no file imports.
- **Advice on code an agent tends to leave behind.** These are advised:
  - a catch that is empty, only logs, or only rethrows
  - a skipped test, or a test without an assertion
  - `console` calls
  - an unused trailing parameter or local
  - a function that only passes its arguments on to another one

  A focused test (`it.only`) and `debugger` fail the change. Neither appeared in 212 known-good commits.
- **Options objects are counted.** A function that destructures more than 6 fields from one parameter (12 for a component) is advised, since that is a long parameter list in another form.
- **File size advice.** A file taken over 400 lines or 40 functions, or one that gains more than 300 lines in one change, is advised. Test files are held to the complexity limits only.
- **The quality gate reads Python.** It uses the same rules and limits as the other languages, read its own way where Python differs, and reports what a change leaves behind under the same rule names: a debugger (`breakpoint()`, `set_trace()`) and an `except` that catches everything and does nothing fail; `print()`, passing on one named exception and a public name nothing imports are advice. A switch that hides a whole file or every rule, such as `# flake8: noqa` or `# pylint: disable=all`, is never a reasoned suppression. The tree-sitter-python 0.25.0 grammar is vendored with its SHA-256 in the manifest. On eight well-kept Python projects the gate fails 13 of 159 recent commits (8.2%) and catches 780 of 800 planted problems (97.5%) ([record](benchmarks/quality/records/calibration-2026-11-12-python.md)).

### Changed

- **The rules carry what the staged workflow learned, for every session.** The digest now says to follow the conventions and layers the project already has, that a change is done only when every line of the request is built, and to test each new input at its edges. Its security floor adds three rules: take from a caller only the fields it may set, bound what untrusted input can cost, and, before finishing a change at a trust boundary, read the diff once as the attacker and once as the person who runs it in production. On small benchmark tasks plain SoMi then solved 47 of 48 draws against 44, its reviewers found no Blocker or Major in 20 reviews against 7 before, and its cost per solved task fell 21% ([record](benchmarks/records/vs-bare-2026-11-17.md)).
- **`/somi-deliver` fixes what its own stages find, and stops on what it cannot.** An investigation of every live staged run found that, on each unsolved one, a stage had written down the deciding gap and no later stage acted on it. The end of a run is now one loop: the reviewers read the whole change, the high-tier hardening pass fixes their findings at every severity and what the request implies but never states, the checks run, and a hardening that changed the tree is reviewed again. A defence that only adds protection is applied; a fix that would change stated behaviour comes back as `needs_decision`. A run is `done` only with no open Blocker or Major and nothing awaiting a decision; it used to say `done` over its own reviewer's Major.
- **`/somi-deliver` spends where it pays.** A failed check gets one repair on the same tier before climbing, and the build is told that meeting the quality limits in touched files comes before not refactoring: every climb on live runs came from the gate. Reviews between milestones run once, at the midpoint of runs longer than three milestones, instead of after each; they were a sixth of a run's spend. The plan gets the scout's size estimate and keeps work to one milestone unless it is several hundred lines or the request names stages.
- **`/somi-deliver` hardens in three steps, and an excuse to skip a defence is checked.** On live runs one hardening agent named a real risk, such as an outbound address on the internal network or a missing safety header, and then argued it away. Now a cheap agent first lists every place the change meets the outside world. The high tier answers each row and each review finding with safe, defend or needs a decision, and edits nothing. A decision must cite the request line it would change: a fresh agent reads only that line and the defence, and where the line's words do not state what the defence removes, the defence is built. A builder on the start tier then writes each defence with a failing test, and a failed check gets one repair. A stage that returns nothing is asked once more, and a review plan that still returns nothing is named as missing. Review findings reach the hardening with their evidence. A safe verdict that rests on the code ignoring, accepting or defaulting something a caller sends is checked too: a fresh agent reads the request's lines and the claim, and where a line's words call for another answer, the safe verdict becomes a defence. On a live run, an input the request said to refuse was called safe because the code ignored it.
- **`/somi-deliver` reads the finished code against every line of the request.** On hard benchmark tasks the staged runs met every unstated safety requirement and still failed on details the request states, such as what an export returns when there is nothing in it. Once every milestone is built, a fresh agent on the high tier reads the change against each numbered line of the request, clause by clause and at the ends of every limit, calls every new command with each input left out and of the wrong type before it tries unusual values, and fixes each gap with a test before the review. Where a clause reads two ways, it takes the reading the words and the project's conventions support best. A rule test it finds wrong, such as one that pins a form the request never gave against the project's own, goes back once to the stage that wrote the rules, and one build then brings the code in line. A line it cannot meet means the work is not done. The rule tests now hold a rule about a list, a count, a limit or a range at its ends as well. The hardening pass first lists every place the new code's output goes, who reads it and what keeps it safe there, and then works through that list. It also checks every lookup keyed by a name the caller sends, so a name such as one of an object's own properties matches nothing. A risk it can show and close with a defence that only adds, such as a safety header or a check on an outbound address, is closed in this pass, even when another layer could also close it; on live runs it named such risks and left them.
- **`/somi-deliver` keeps the project's own conventions.** Its builders start in fresh context from the request's own lines, so a convention a normal session picks up from the README, such as how a missing value is answered, never reached them: on a benchmark task, two of three staged runs answered a missing field differently from what the project documents, which plain sessions got right. The scout now quotes the conventions the docs and code set for code like the new code, and the rule tests, every build and the hardening pass receive them; the hardening pass checks every new input against them.
- **`/somi-deliver` checks what it was asked for.** The plan names the request lines each milestone covers, and a line no milestone took is added to the last one. A check reports each command's exit code and passes only when every one is 0; it used to be a cheap model's reading of the output. The final check runs every milestone's rule tests, compares each rule file with a copy taken by a check when it was written, and runs the project's whole suite, with a test command the scout saw work.
- **The staged result puts what the session acts on first.** Status, the reason it stopped, the reviews to record and anything needing a decision come first, and the builders' prose is capped and last: a host cut the end off long results, where the reviews were, and sessions ran a second review they could not read back.
- **`/somi-deliver` ends with a hardening pass on the high tier,** after the reviewers have read the whole change. It is SoMi's expensive path, and it has to buy what plain SoMi does not. On the two benchmark tasks a bare agent fails, what decided the result was an unstated safety requirement.
- **Large code work ends with a check against the request.** Before saying it is done, the agent goes through the request line by line, checks that each requirement is built and has a test, and builds what is missing. On a large benchmark task, bare and SoMi alike left the request's last feature unbuilt on most draws.
- **The usage benchmark moved to a private repository.** Its harness, task corpus and pre-registration are no longer part of this repository or of a plugin install, so the hidden tests and reference solutions stay out of training data. It measures this repository at a pinned commit. Published records are now in `benchmarks/records/`, and `docs/BENCHMARK.md` still describes the method and the results.
- **A function already over a limit may not keep growing.** It still only warns when it gets a little worse. More than 10 cognitive points or 40 lines in one change now fails.
- **A benchmark does not trust a skip.** Every file a change touches is scored, even one marked as generated or vendored, and even one that was skipped before the change; only what the change added counts as new. In a project the skips hold. Skipped files, and changed files in a language the gate does not cover, are listed in the result.
- **Old callbacks are not scored as new.** An anonymous function, such as a test, is paired with its old version even when the change edited its first line. On vue core this removed all 4 false failures.
- **Tests in .NET test projects and in `test.ts` or `spec.ts` files are treated as tests.**
- **A C# property's `get` and `set` are functions of their own,** named for the property, so a deep getter is held to the same limits as a method.

- **`/somi-deliver` builds large work milestone by milestone.** It used to hand a whole request to one build agent: on this repository's benchmark spec, one agent built six workstreams in a single 94-minute context. Now a plan stage on medium cuts the work into at most 8 milestones, and each gets its own rule tests, build and check, in fresh agents, with what the earlier builders reported. A long run is reviewed once at its midpoint, and its Blockers and Majors go to the next builder. Only the review of the final tree is returned to be recorded. A milestone that fails stops the run, and the result names what was not started. Small work is one milestone.
- **Deferred work is left out of a staged run and named.** The plan lists every part the request defers or leaves to the maintainer, such as a paid run, an approval or a review by a person. The rule tests and the builds skip it, and the result lists it as `deferred`. On the benchmark spec, a rule test that asked for registered tasks pushed the build to write placeholder tasks to pass it.

### Fixed

- **A typed `/somi-deliver` always starts the workflow.** On one benchmark draw the session called `somi_route` with no arguments, got plain steps and built inline, and the result read as a staged run. The router now treats a message that starts with the command as staged, and takes its text as the request when none is passed; a session that cannot start workflows asks again with `staged` false for the steps.
- **Workers and staged-workflow stages read SoMi's rules.** The rules reach the conversation through a session-start hook, which an agent SoMi starts does not get. On two security benchmark tasks the staged builder never saw the security floor and missed the trap that somi5's main session caught on most draws. A worker's brief and the workflow's rules and build stages now name the rules file and read it first.
- **The same edit to code that was already copied is not a new copy.** On a benchmark task built from one template, adding one field to 24 copies of a service failed the change with 72 copies, and the agent spent its turn refactoring code it had not written. An exact copy now counts only when most of its stretch was not copied before. On fifteen projects, known-good commits failing on copies fell from 10 to 6 of 212, and the same planted copies were caught as before.
- **Two parses that start together share one load of the parser.** Each used to start the runtime itself, and the second start broke the grammar the first had loaded. Nothing in SoMi parses concurrently yet.
- **The gate no longer crashes on deeply nested code.** On prettier, a stack overflow ended the whole run. Now such a file is reported as not analyzed, which fails in a benchmark, and the gate goes on. Its added lines are still checked for suppressions, line by line.
- **A blocked build in `/somi-deliver` goes back to the user instead of up a tier.** A hook, a missing decision or a contradiction does not yield to a stronger model: on the benchmark spec, the high-tier build ran 94 minutes and was still blocked on the same install. Only failed checks send a build up a tier, and that build now gets the first one's own report as well as the failures.
- **A staged build that did only part of its work is not reported done.** A builder lists what it left undone, and a list that is not empty makes the run `needs-attention`. A run for a three-repository request had built one repository and said `done`. Later milestones and deferred parts go in a field of their own, `not_mine`: on the first live smoke run, builders listed them as undone, which stopped two multi-milestone runs after their first milestone. The plan also keeps most work to one milestone, because it had cut a 60-line task into four. Milestones quote the request and decide nothing about how to meet it, and an open line is marked open with no hint at an answer and settled by the builder, never deferred to the user, and where a milestone and the request differ, the request wins: on three runs a plan read "every cell must show what the data says" as "never neutralise a formula", every later stage followed it, and the safety test failed where bare passed. A builder can name the rule tests it thinks are wrong; they go back once to the rules stage, which fixes a wrong test and keeps a right one, and the build runs again. The rule tests now meet the quality limits before any build: on the same run, a test helper over the parameter limit failed every build of a milestone, because a builder may not change the rules file.
- **A staged run with no separate model for the tier above does not build twice on the same model.** Started by hand with plain text, or with the same model for both tiers, a failed check used to rerun the build on the session's model. Now the run stops after one attempt. The result's `climbs_on_failed_check` says where a failed check would send the build, and each milestone's `tier` says where its build ended; the earlier name, `escalation`, was read by a session as a climb that had happened.

## [5.1.1] — 2026-11-12 — fix: a staged run's security review is recorded, not rejected as missing

**Patch.** A fix, and a change to the release workflows. No migration action for users. The maintainer keeps `HOMEPAGE_DISPATCH_TOKEN` as a secret of the `homepage` environment.

### Fixed

- **A security review that `/somi-deliver` ran is recorded instead of rejected as missing.** On Copilot CLI a staged run ended with `somi_review` refusing it: `no review from: somi-security-reviewer`. A reviewer's report over the 2,048-byte cap was refused whole. The session cannot shorten a reviewer's report, so it sent none, and a missing security review is refused. Now a report over the cap loses its Nits and then its Minors, last first, until it fits. The answer says how many were dropped. A Blocker or Major is never dropped, and a report still over the cap without its Minors and Nits is refused with advice to run that reviewer again. The workflow now asks each reviewer for its report in the shape `somi_review` records, because without one a host hands back text. A reviewer that returns nothing is listed in `reviews_missing` and the run reports `needs-attention`, so the session runs that reviewer instead of recording an empty set. The advice for a finished run now says to pass its `review_tree` as `tree`; it had the two names the wrong way round.

### Changed

- **The homepage ping is visible when it fails, and its token is limited to main.** `homepage.yml` and the `homepage-ping` job in `publish.yml` no longer hide a failed ping with `continue-on-error`: a failed call leaves a warning on the run, so an expired `HOMEPAGE_DISPATCH_TOKEN` gets noticed, and the run still succeeds. Both jobs run in the `homepage` environment, which only `main` can use; keep the token there as an environment secret. The release ping runs only for a release dispatched from `main`. A manifest or image change now sends `project-updated` instead of `project-released`.

## [5.1.0] — 2026-11-12 — feat: the quality gate covers C#

**Minor — additive.** Commands, agents, skills, hooks and the MCP tools are unchanged. No migration action required.

### Added

- **The quality gate covers C#.** A `.cs` file is parsed with `tree-sitter-c-sharp.wasm`, vendored unchanged from @vscode/tree-sitter-wasm 0.3.1 and checked against its SHA-256 like the other grammars. Each method, constructor, local function and lambda is a unit scored by the same SoMi-CC v1 rules and held to the same limits. Copies and `#pragma`/`[SuppressMessage]` suppressions are not checked in C# yet.
- **A new function is matched to its old version by its parameters as well as its name.** A new C# overload, or a constructor beside a destructor of the same name, is held to the limits as new instead of being compared with an older method of that name. A function whose parameters changed is still matched by name, so it is judged against its old self.

## [5.0.4] — 2026-11-11 — fix: `somi init` finds the host, and the workflow loads into an open Copilot session

**Patch — fixes only.** No migration action required. Closes #60.

### Fixed

- **A bare `somi init` works.** It used to stop with `init takes --host copilot` and exit 64. It now finds Copilot CLI by its environment or its `~/.copilot` folder (or `COPILOT_HOME`) and registers the workflow, and on Claude Code it says the plugin needs no setup and exits 0. `--host claude|copilot` still decides it when given.
- **"Current" no longer reads as "loaded".** The init result and the staged-workflow advice now say that an up-to-date extension file is not yet a loaded extension, and name the recovery that keeps the conversation: reload extensions in the open session, then start the workflow again; `/clear` or a new session is the fallback, and Copilot must be in experimental mode.

## [5.0.3] — 2026-11-10 — fix: `/somi-deliver` works on Copilot CLI without a setup step

**Patch.** Fixes for Copilot CLI, and `somi launch`, a CLI helper outside the public surface. One optional clean-up: a project that ran an earlier `somi init` should delete `.github/extensions/somi/`.

### Fixed

- **`/somi-deliver` works on Copilot CLI without a setup step.** Copilot loads a workflow only from an extension, and SoMi wrote that extension only into a project where someone ran `somi init --host copilot`, so everywhere else the agent was told to run init, and `/somi-deliver` failed with `No workflow registered with name "somi-deliver-stages"`. The session-start hook now writes one extension for every project in the user's Copilot folder, `$COPILOT_HOME/extensions/somi/extension.mjs`, and keeps it pointing at the installed plugin. A session that was open before then gets it after `/clear`. It never overwrites an `extension.mjs` SoMi did not write, it loads with nothing registered once the plugin is uninstalled, and `"copilot": { "workflows": false }` in the global config turns it off. `somi init --host copilot` now writes the same file, for a session that started before the plugin was installed, and `somi doctor` says when it is missing.
  - **Migration:** delete a `.github/extensions/somi/` folder that an earlier `somi init` wrote into a project, or the workflow is registered twice there. `somi init` and the doctor say so.
- **The docs say `/somi-deliver` on Copilot.** Copilot lists plugin commands by their plain names only, so `/somi:somi-deliver`, the Claude Code form, answered `Skill not found`.

### Added

- **`somi launch`.** `somi launch claude|copilot` starts the host with `--agent somi:somi` and the model the global config sets for the conversation's tier, medium unless `tiers.main` says otherwise, and Copilot in experimental mode; anything after it goes to the host, and a flag you pass yourself is not added again. A project's config does not choose the model here. Wrap it in an alias of your own. On Windows, `somi launch` finds the host by `PATH` and `PATHEXT`, and starts an npm `.cmd` shim through `cmd.exe` with each argument quoted for it.
- **A tile on the skathio homepage.** `.github/homepage.json` describes SoMi's card on https://skathio.github.io/: its name, kind, description, tags, colour and branding image. After a release, `publish.yml` asks the homepage to rebuild, and `homepage.yml` does the same when the manifest or the image changes. Both use the secret `HOMEPAGE_DISPATCH_TOKEN`, and both skip the ping without failing when the secret is not set.

### Changed

- **The SoMi mark in the skathio family style.** The eye is redrawn as a vector, `site/brand/somi-mark.svg`: three tomoe sweeping around the pupil, glowing in SoMi's red in a dark disc with a deep red ring, matching the other skathio marks. Every icon size, the plugin icon and the homepage card image are rendered from it.
- **A page-only site deploy needs the production approval.** Running `site.yml` by hand now waits at a `gate` job for the `production` Environment's owner approval, the same single approval a release needs at `publish`. A release still asks once: its page deploy runs after `publish` and skips the gate. A cancelled run now also stops the page deploy.

## [5.0.2] — 2026-11-09 — fix: a turn that changed nothing no longer runs the quality gate, and the gate is faster on large branches

**Patch — fixes only.** No migration action required.

### Fixed

- **A turn that changed nothing no longer runs the quality gate.** The end-of-turn check scored the whole branch whenever the tree differed from the last one it had checked, so a question asked after you edited a file yourself, or after the host had cut the check off, waited for a full scan of the branch. The prompt hook now notes the tree as the turn starts, and a turn that leaves it as it found it ends at once. A background task's notice carries on the turn before it, so what the task changed is still checked. The tree is also marked before the gate starts, so a check the host stops part way is not started again on every later turn.
- **The quality gate reads files in batches.** It started one git process for every changed file and for every file it compared copies against, and on a large branch that was most of its time: on SoMi's own 5.0 branch, 14 seconds become 4 with the same report. With no changed code that copies could be in, it no longer reads the rest of the repository at all.

## [5.0.1] — 2026-11-09 — fix: a configurable quality gate time limit, and the end-of-turn check no longer cut off by the host

**Patch — fixes only.** No migration action required. A large change may want a longer time: set `quality.timeout_seconds`.

### Fixed

- **The quality gate no longer times out on large changes.** It had a fixed 120 seconds, and the end-of-turn check ran under the host's own hook limit, about 30 seconds on Copilot CLI and, by its documentation, 60 on Claude Code, after which the host ended the turn as if the gate had passed. The gate now has 300 seconds by default, and `quality.timeout_seconds` sets it from 10 to 1800: the user's config either way, and a project's only to lengthen it. The end-of-turn hook asks the host for 1860 seconds. A gate that runs out of time says so and how to give it longer, through `somi_quality`, `somi check`, `somi pr` and the end-of-turn check, instead of an `ETIMEDOUT` read as code to fix. `/somi-config` shows and changes the value.
- **A slow quality gate no longer starves the tests in `somi check`.** Their 60-second budget now starts after the gate.

## [5.0.0] — 2026-11-09 — feat!: your agent stays in charge and SoMi advises, with six commands, a quality gate and one reviewer per change

**Major — breaking.** A ground-up rebuild of how SoMi runs, keeping what it is for: pass any request or ticket, and it picks the right workflow at the lowest cost that does the job well. Remove a 4.x install before installing 5.0, and see [the migration guide](docs/MIGRATING-TO-5.md).

### Measured

On the pre-registered benchmark (Sonnet, 16 tasks, 96 draws an arm, rule 7d7837121fdb, [`docs/BENCHMARK.md`](docs/BENCHMARK.md)), 5.0 solved 90 draws against a bare agent's 72, passed the quality gate on all 96 against 84, and had 62 strict successes against 46. It cost 1.28 times bare per solved task, under the registered 1.5, and `decide` passes it. Two earlier 5.0 candidates solved more than bare too but cost 1.68 and 1.74 times as much, and their records are in the git history. On these tasks the agent rarely routes, so the gain comes from the rules digest, the quality gate and the review; routing has not been measured on work large enough to need it.

### Breaking changes

- **Six commands, and everything else in the chat.** The 4.x commands are gone. Ask for a change, a fix, a refactor, a plan, a review or the pull request text in plain words, or paste a ticket. What remains is `/somi`, `/somi-deliver`, `/somi-review`, `/somi-quality`, `/somi-status` and `/somi-config`, each prefixed because Copilot does not namespace a plugin's skills and its own `/review` and `/pr` hid SoMi's.
  - **Migration:** see the command table in [MIGRATING-TO-5.md](docs/MIGRATING-TO-5.md).
- **Six agents:** `somi`, three workers named for their tier, `somi-reviewer` and `somi-security-reviewer`. The other 4.x specialists are role text that `somi_route` returns.
  - **Migration:** start with `--agent somi:somi` to route plain prompts.
- **Six MCP tools:** `somi_route`, `somi_review`, `somi_quality`, `somi_note`, `somi_plan` and `somi_pr`. `somi_command`, `somi_skill`, `somi_agent`, `somi_agent_info`, `somi_resolve`, `somi_config`, `somi_tier` and `somi_loop` are gone.
- **New state.** `.somi/plans/*` and `.somi/reviews/*` are no longer read or written; there are no progress or diary files.
  - **Migration:** ask the agent to run `somi migrate` once, which copies open findings and decisions over and changes no old file.
- **Config.** Per-agent `cost.*` settings no longer apply: tiers are set per host, with `main` for the conversation and `ceiling` to cap them. `sizing.*` keys are now `signals.*`, and `.somi/rules/99-overrides.md` is no longer read.
  - **Migration:** see the config section of [MIGRATING-TO-5.md](docs/MIGRATING-TO-5.md).
- **Copilot hooks come from the plugin.** Copilot CLI runs Claude-format plugin hooks, so `somi init --host copilot` writes only the extension that registers `/somi-deliver`.
  - **Migration:** delete a `.github/hooks/somi.json` from an earlier init, or every hook runs twice. `somi init` and the doctor say so.

### Changed

- **Your agent stays in charge, and SoMi advises.** The agent holding the conversation can read, answer, edit and ask at any point. A small, clear change it does itself, as a bare agent would; for a ticket, large work or a request that fits no obvious workflow it asks `somi_route` once and gets the workflow as steps, each with its tier and whether it runs here or on a subagent. SoMi keeps no workflow state, so nothing refuses your next request. A release candidate built on a step engine proved too restrictive in real use and is gone.
- **The conversation and code run on medium, as a bare agent's do.** On the low tier, builds broke rules and fell below the quality bar, and fixing them cost more than the low tier saved. The low tier finds files and runs checks, and work that needs more, such as design, goes up to a worker on the high tier. `somi setup` puts the conversation on another tier if you want.
- **The quality gate runs when a turn that changed code ends,** on Claude Code and Copilot CLI alike, and sends anything over a limit back to the agent before any review. The agent never adds an exemption to get past it. On the three benchmark tasks where the gate fires, SoMi went from 7 of 18 draws within the limits to 17 of 17, at about the same cost.
- **One reviewer per change, chosen from the real diff.** No signal, no review. A signal gets the code reviewer on medium, and a trust boundary gets the security reviewer alone, on the high tier, reviewing the rest of the change too; any fix stays in the conversation. In the ablation two reviewers were most of SoMi's extra cost. A changed interface, a large diff or several modules no longer call for a review on their own, and a clean review is not asked for again while it still covers the change.
- **Only a Blocker, or a Major confirmed on a trust boundary, blocks a change,** and after two passes the question goes to you.
- **The pull request gate.** `somi_pr` refuses clean text for a change that needed a review and has none, that has an open blocking finding, or that fails the quality gate. Going ahead without the review writes a label at the top; nothing goes ahead below the quality bar.
- **The router reads tickets the way people write them.** A bug is known by its symptom and its guess at the cause, a refactor by the shape it fixes, "error" in a spec is not a bug, and a long ticket is routed by its opening. Keyword rules still miss most bug reports written in new words: 11 of 24 fresh tickets were routed right, and the router's labelled set scores 85%. A request no rule places goes to build, and the answer names the other routes.
- **Work handed down keeps the conversation's decisions.** A worker's brief and each workflow stage get your earlier messages in the session, quoted as data, so a rule set in the first message still holds in the fourth.
- **State is a small ledger and a review record, both written by the tools,** plus one plain plan file, `.somi/plan.md`. The ledger comes back at every session start, after compaction and with every route.
- **Rules arrive at session start and after compaction,** as a short digest, not on every prompt.
- **The OS sandbox is the security boundary on both hosts.** `somi doctor` proves it with vendor probes, and also warns about tiers with no model, Copilot's Auto, hooks that seem not to be running and hooks registered twice. Hooks are tripwires, and the policy-file guard is frozen.
- **A hook gives SoMi's workers and reviewers their tier's model** from the agent's name, and keeps them in the foreground on Claude Code.
- **Hook denials exit 2,** and hook output carries both hosts' fields.
- **Benchmark v2:** both arms on the same session model, hidden tests, a score for the tests each draw writes against the task's recorded mutants, the quality gate, every arm given the same plain request through its real entry point, dollars per solved task from billing, an A/A control and a mechanical release rule. Draws rank on results first: a strict success needs the hidden tests, valid own tests and the quality gate.

### Added

- **A quality gate for the code a change adds.** `somi_quality` and `/somi-quality` score new and changed functions in JavaScript, TypeScript, TSX and CSS for cognitive complexity, nesting, length and parameters, and check copied code, newly added suppressions, and how much complexity one change adds to a file. It runs per commit, per pull request, or on the whole codebase for a cleanup. Old code is not failed, but it may not get worse, and a function moved unchanged between files is not added complexity. It is calibrated on 12 well-kept projects: it catches about 97% of injected smells and fails about 15% of their own recent commits. You set the limits in your global config, and a project can only tighten them. `somi check` runs it at commit scope and `somi check --full` at branch scope.
- **`/somi-deliver` runs large work as a staged workflow,** on Claude Code and Copilot CLI: a scout on low, your rules written as tests on medium, a build on medium that steps up a tier when the checks, the gate or the rule tests fail, the checks, and the review the diff needs. Only you start it. On Copilot, `/somi-config` registers it, and it runs in experimental mode.
- **Shards:** `somi slot <step> <plugin:component>` connects another plugin's skill, agent or tool to a named step. Shards keep working when a plugin updates and say so, and anything that writes outward asks first.
- **An `access-control` signal** on changed role, permission, owner and tenant checks, added or removed.
- **Six expertise skills, loaded when work calls for them:** secure coding, threat modeling, a testing checklist, CI and infrastructure gotchas, a performance method, and accessibility, plus `perf`, `migrate` and `accessibility` routes.
- **`/somi-config` does the setup from the chat:** it checks the setup, writes the agent for `tiers.main`, and connects shards, by running SoMi's own commands for you.
- **An update notice** that tells you a newer version exists, and never updates anything.
- `somi setup`, `somi migrate` and `somi init --host copilot`.

### Removed

- The 4.x commands, specialists, flow skills, the `somi-flow` runner and `somi-general`.
- `clean-code`, `solid-principles`, `reasoning-craft` and the general `observability` skill, as the evidence shows they do not pay.
- Pre-code sizing, the design and planning document chain, parallel orchestration, bounded loops and their state, and the diary and progress files.

### Fixed

- **The security reviewer no longer runs for a regex or a comment.** A regex's own `.exec(` is not a shell call, and a whole-line comment naming `fetch`, a sink or a permission does not count. Any other `exec`, a call with a comment after it, and a key pasted into a comment still fire.
- **The mutation check no longer reports a partial run as a pass.** It runs every mutant, says how many ran of how many, and fails when any was left out, timed out or had no mapped tests.
- **A field the model made up in a tool call** is named back to it, instead of reading as an empty request.

## [4.1.1] — 2026-11-04 — fix: loop plan files saved with CRLF on Windows, comma-joined `--files`, `--findings` from PowerShell

**Patch — fixes only.** A stopgap for the parts of issue #46 that are bugs in 4.1 and small to fix; the loop
lifecycle items (resume after a stop, pause, counters kept across restarts, a per-iteration baseline) and the
PR-review-driven loop are left to 5.0.0. No migration action required.

### Fixed

- **A loop no longer refuses a plan file saved with CRLF line endings or a UTF-8 BOM.** With Git's
  `core.autocrlf=true`, or Windows PowerShell 5.1's `Set-Content`, `progress.md` gets CRLF, and `step open`
  refused the iteration as `not-declared` (64); the diary and progress writers refused the file the same way and
  handed their lines back as `unwritten`. `progress.md`, `diary.md`, the diary archive and the phase files are now
  read with a leading BOM dropped and every CRLF read as LF, and a writer saves the file back as LF. A lone CR is
  still refused as before.
- **`--files` refuses a path that holds a comma** (64, naming `files`, before any state is written or pass is
  counted), in `step open`, the `somi_loop` tool and `init`: `a.js,b.js` was recorded as one path, so the diff gate
  measured a scope that matched nothing. Paths are separated by spaces, or given as a list in the tool. A real file
  name with a comma can no longer be put in scope by name.
- **`--findings` and `--fixed` take `@<file>`.** Windows PowerShell 5.1 strips the double quotes inside an argument it
  passes to `node`, so JSON typed on its command line reached `somi-loop.mjs step after-review` broken and was
  refused as `--findings expects JSON text`. `--findings @findings.json` reads the JSON from a UTF-8 file (a BOM is
  dropped), and the refusal now says to do that.
- **The `somi_loop` tool's `no-host-root` refusal (67) says why.** It now says the host set no
  `CLAUDE_PROJECT_DIR` and answered no MCP `roots/list`, and that a `project_dir` alone never authorizes a write,
  and to run the loop through the CLI from the project directory. The rule itself is unchanged: a write still needs
  a root the host supplied.
- **The CHANGELOG lists the `somi_loop` tool under 4.1.0**, which shipped it, instead of under `[Unreleased]`.

## [4.1.0] — 2026-10-27 — feat: the `somi` front door only dispatches; every workflow runs in the `somi-flow` runner from its own flow skill

**Minor — additive.** Commands, agent names, tiers and the MCP tools are unchanged; two agents and
32 skills are new. No migration action required.

### Fixed

- **The `somi` front door did the work itself about half the time.** It ran each command's
  procedure in its own context and recursed into sub-commands, so over one `/ship-loop` run its
  own context held about 115 KB of prompt and procedure text, against about 25 KB now (measured with
  the L0 tool; `@somi /plan` 53 KB → 25 KB). Once
  that context was full or compacted, it often stopped starting agents and did the planning,
  coding or reviewing itself. It is now a dispatcher of about 85 lines that carries no procedure
  text: it strips its `/somi` marker, picks one flow (a known command, or the `somi-routing` table
  for free text), announces it, and starts **one** agent. It never edits, runs commands or follows a
  procedure. A drift test keeps its list of known commands equal to `commands/`.

### Added

- **`somi-flow`** (agent, default `medium`): runs one named workflow end to end from its flow skill,
  starting the specialists through `somi-dispatch`. A composite workflow (`/ship-loop` running
  `/plan-loop` and `/code-loop`) runs its sub-flows inside the same runner, so the chain stays two
  levels below the session: within Copilot CLI's nesting, and Claude Code's default.
- **`somi-general`** (agent, default `medium`): the fallback for requests that match no workflow
  (questions, explanations, research, housekeeping). It edits no tracked files and returns
  `REROUTE <flow>` when a request turns out to be a workflow. `somi-routing` gains the matching
  "none of the above" row, plus a `status` row.
- **`somi-checkpoint`** (skill): neither host lets a subagent ask the user anything, so a gate inside
  a runner (a slug confirmation, `DECISIONS-NEEDED`, `/ship-loop`'s brief-handoff gate, `/pr`'s
  confirmation) saves its state, returns a `CHECKPOINT` block and stops; `somi` asks you and starts
  the runner again with a `RESUME` block. It also defines the `DONE`, `STOPPED` and `REROUTE` blocks.
- **`flow-status`** (skill): the dashboard, moved out of the front door.

### Changed

- **Every workflow's procedure is now a skill,** `skills/flow-<name>/SKILL.md` (25 of them, moved
  verbatim with links rebased). `commands/<name>.md` is a thin wrapper that loads it, so a typed
  command and the runner follow one procedure. Flow skills are `user-invocable: false` with a
  one-line description, to keep the skill listing small. `somi_command` still serves the command
  file, which is now the wrapper; read a procedure with `somi_skill`.
- **The five largest agents are light.** `somi-planner`, `somi-discovery-analyst`, `somi-coder`,
  `somi-reviewer` and `somi-designer` keep their role, tier note, `low` trims and write contract
  (37 to 61 lines, from 192 to 394); their procedures moved to `role-planner`,
  `role-discovery-analyst`, `role-coder`, `role-reviewer` and `role-designer`, which the agent loads
  first. An agent that cannot load its role skill stops and says so.
- Gates follow the move: the dispatch-reference and dispatch-line gates, the `/ship-loop` checkpoint
  gate, the review-panel seat derivation, the size-tier text guards and the coder's Decision Ladder
  check now read the flow and role skills. The size ledger entry for the planner moved with its
  text to `skills/role-planner/SKILL.md` (402 → 354 lines); `somi-discovery-analyst` left the ledger.

- **What a code loop's agents share: a run card.** `scripts/somi-card.mjs` prints, from the loop state, the
  few facts every coder and reviewer start needs (SoMi's script path, the project, the plan files, the files in
  scope, the baseline, the test command, which files only the orchestrator writes): under 2 KiB, byte-stable,
  no history, so the reviewer stays independent. `/code-loop` pastes it first in every briefing. Its
  orchestrator no longer reads or edits the iteration's code, runs its tests or reviews it, and flows that call
  SoMi's scripts name `${CLAUDE_PLUGIN_ROOT}`, which Claude Code fills in when it loads the skill.
- **The test suite runs in parallel, and CI splits it over four runners** (`tests/scripts/suite-plan.json`):
  `npm test` runs its scripts half the cores at a time (`SOMI_TEST_JOBS`), runs
  `eval-gate-micro-tasks.sh` by itself (a hidden-suite family uses 3 s of its 10 s limit and failed under
  load), and CI runs three shards of slow scripts beside the rest (`SOMI_SUITE_SHARD`); a plan that names a
  script `validate.sh` does not queue fails the run. CI went from 31 to under 10 minutes.

### Verified live, and what it fixed

Live runs on Copilot CLI 1.0.103 (`copilot --agent somi:somi -p ...` in a throwaway repo, full debug
logs):

- A one-line bug fix: `somi` loaded only the routing and dispatch skills and started `somi-flow`;
  the runner loaded `flow-code` and started `somi-coder`, which loaded `role-coder` two levels
  down and made the edit. The front door did no work. 1.74 AI credits for a one-line fix: each level
  loads its own prompt and skills.
- `/plan` across two turns: the runner stopped at the slug gate and at the planner's scope
  decision, `somi` asked each time and stopped, and `--resume` with an answer continued the flow.
  No decision was recorded as user-verified without an answer.
- Fixed along the way: in `-p` mode `somi` answered checkpoints itself (Copilot tells it no user can
  reply), `RESUME` dropped the request, and a resumed runner resolved agents for the wrong host. A
  checkpoint now ends the dispatcher's turn even in a non-interactive session; `RESUME` keeps every
  briefing line but `flow:`; the runner passes the briefing's `host:` to every resolve.

Not verified: that a runner's subagents receive the repo's instruction files on Copilot, and a live
run on Claude Code (the suite only). On Copilot the agent's id is `somi:somi`; `--agent somi` is
refused.

### Measured

L0 (exact injected bytes, `benchmarks/usage-speed/reports/`): the `somi` front door's own context
for `@somi /plan` falls from 53 KB to 25 KB (-53%), and over a `/ship-loop` run from 115 KB to 25 KB
(-78%). The cost is on Claude Code's typed commands: each now injects 2 to 6% more bytes (the wrapper,
the extra skill and agent headers, the routing rows).

L2 (48 live draws on Claude Code, low tier, against 4.0.0 `f4e7cc1`; `reports/03c1f76-vs-f4e7cc1.md`):
inconclusive on every metric. The point estimates lean worse (SoMi-arm overhead +31% time, +32% cost,
tokens +22%, turns +7%, mostly S3), with every interval including no change; the quality guard is clear.
Two of eight `/ship-loop` draws on S2 scored 0/31: sizing put T1 at `full` in 3 of 8 draws (4.0.0: 0 of 8,
an estimate of about 110 lines against the 100-line limit), and a `full` run stops at the planner's
decisions when no one answers. One of those draws also showed the main thread handing `/plan-loop` to a
`somi-flow` subagent; the command wrappers now say a sub-workflow runs inline in the main conversation.

The run card, the orchestrator limits and the script path, measured together against that 4.1.0 baseline
(`reports/6cced12-vs-03c1f76.md`): **no measurable cost saving.** The primary metric, cost overhead, reads 0.87
(0.70 to 1.41, inconclusive) and the SoMi arm's own cost 0.99. The transcripts show the orchestrator limits
working (on S3 the main thread's cost fell a quarter and the coder's rose about as much: the coding moved to
the coder) and the card saving nothing on these scenarios, whose loops rarely start a second coder or reviewer.
The orchestrator limits and the script path stay for what they fix (the orchestrator coding, a search
of the disk for SoMi); the card stays as the shared-context mechanism, with no measured benefit yet. L0 rises 1.3%.

### The `somi_loop` MCP tool

These entries shipped in 4.1.0 (the published package holds `scripts/lib/loop-step-tool.mjs`) but stayed under
`[Unreleased]` until 4.1.1.

#### Added

- **A bundled `somi_loop` MCP tool runs a bounded-loop transition in one call, and `/code-loop` and `/plan-loop` now run
  on it.** `step` is `open`, `after-code`, `after-review`, `close` or `status`, over the same code as
  `somi-loop.mjs step <name>`; a clean pass is four tool calls plus the two agent starts. Every outcome is the engine's
  JSON: a fired gate (exit 2 to 5) is a normal result, any other nonzero `exit` a refusal marked `isError`. The tool
  writes the diary entries and the iteration's progress row and hands back as `unwritten` what it did not write (a
  plan loop's `awaiting-approval` Status line always). A cap argument (`max_passes`, `diff_cap`) can only lower a cap
  in force, and the server's environment never sets one. A write needs a project root the host supplies, else exit 67;
  `project_dir` can narrow inside a host root, and `status` alone may read one without it. Both flows keep the CLI
  procedure as their "Host fallback".

- **The `somi_loop` tool no longer refuses the calls a model makes by habit.** `open` reads `files` from the iteration's
  "Files (approx)" line in its phase file, a progress table with its own columns is updated by its header names, a diary
  with only its heading takes its entries, `host` and `project_dir` are ignored where unused, and `after-review` names a
  missing `review` and drops a finding's unknown keys.
- **`after-review` reads a finding's `severity` and `confidence` in any letter case, and a refused finding names its field and index.**
  `"confidence": "high"` is recorded as `High`; a value still outside the set is refused as
  `findings[2].confidence: must be one of High|Medium|Low`, where it used to be a message that named no field.

#### Fixed

- **The code loop's diff gate no longer misses changes.** `check-diff` and the loop step skipped untracked files
  whose names git quotes (non-ASCII, a tab, a quote), dropped the whole count when the changed-file listing passed
  1 MB, and counted a file as zero lines when git prints it as binary: a NUL byte, or a `.gitattributes` `-diff` or
  `binary` line the coder adds. Files are now read NUL-separated with no size limit that silently drops them, and a
  file git calls binary is counted from its old and new contents. The delta review is told to use
  `git diff --text`, so it sees those lines too.

#### Changed

- **A clean `close` now leaves progress.md complete.** The writer sets the phase's `Iterations done / total` cell to the
  number of that phase's iterations marked done (the total and the phase Status are kept; a count above the total is left
  as it was and comes back as a `notice`), and adds the `**Last activity**` line at the end of the `## Status` section
  when the file has none. A progress.md without a single `## Status` section is handed back as `line-missing` (it was
  `row-missing`). A phase table the writer cannot read is skipped silently.
- **The phase done count and the Last activity insert are stricter about what they touch.** Only the first table of
  `## Phase progress` is read, and only when its second line is a separator row; a repeated iteration id counts once
  and a row of another width is not counted; a Status section that already has a Last activity line in another
  spelling (`**Last activity:**`, plain `Last activity:`) is handed back as `row-ambiguous` instead of getting a second
  line; an `a/b` cell with more than 4 digits is read as absent, and the above-total notice now leads with the phase
  text. The loop flows say the verdict follows the findings: with a finding at or above the floor, a reviewer's
  `approve` or `approve-with-comments` goes in as `request-changes` (the tool's refusal of an approve with one is
  unchanged).

- **The coder agent cannot write the loop's state, and `init` refuses a repository the diff gate cannot measure.**
  `guard-protected-paths` now refuses a Write or Edit to `.somi/somi-state/loop/*` and `.somi/somi-state/run/*`, as it
  already does for the tier records; the loop's own scripts write them from node and are unaffected. A code loop's
  `init` refuses a repository with submodules (exit 64, nothing written) instead of failing on the first measurement,
  and the refusal for an untracked nested repository now says to add it to `.gitignore` if it is not a submodule.
  The protected-path guard now reads `\` as `/` and resolves `..`, `.` and `//` before matching (so
  `.somi/plans/../somi-state/loop/x` and `.git\config` no longer slip past any protected path), refuses a write at a
  protected directory's own path (`.git`, the plugin install, the tier, loop and run state), matches `.git`, `.somi` and
  `.claude` case-insensitively, and checks every path key a call carries
  (`file_path`, `notebook_path`, `path`), refusing one that is not a string. With the secret-write guard it also
  covers `MultiEdit` and `NotebookEdit`, in `hooks/hooks.json` and in the vendored `.claude/settings.json` matcher;
  a registration test checks that both files list every file-writing tool.

- **The loop's progress.md reader is stricter and the step tool's stored state is bounded.** `open` and the iteration
  writer read the `## Iteration progress` section through one reader: the file must start with a `# ` title and have
  no carriage return, the heading must appear once, and the section (which ends at a heading of any level) may hold no
  code fence or `<!--`; a Status cell named like an `Object` member (`constructor`) is a refused move, not a crash. A
  cursor entry in a loop state is read back only if its `out`, `review` and measured-tree fields have their types and
  bounds, a replayed response carries only the fields a step stores, and a passed `after-code` records the tree it
  gated and drops it when a later call stops at the diff gate. A repeated `after-code` may strengthen the review
  lens or widen its scope (it never weakens it) instead of being refused. `open` shows the caps after a tightening
  argument, `status` counts the findings it cuts and marks them as data, and an unexpected error is logged and
  returned as exit 70 (65 stays the unknown agent).

- **Renames count as a delete plus an add.** A rename into an out-of-scope path now counts as out of scope, in
  full, in the diff gate and in the delta review's file list.
- **The diff gate refuses (exit 64) instead of counting a smaller diff** for a file git cannot read, an
  assume-unchanged file or a skip-worktree file that is on disk, a git replace ref, a listing over 256 MB, or a
  `clean`, `smudge` or `process` filter in the repository's own, worktree or command-line git config. Submodules are
  not supported: a repository with a gitlink in the index or in HEAD, or with a checked-out submodule (a nested
  repository git lists as untracked), is refused before anything is measured. The message names the cause; for an
  unreadable file it also says to leave the path out with `.gitignore`. Filters in the user's own git config are not
  checked. A sparse checkout and a `.gitignore` that lists `.somi` are measured, not refused (an untracked file outside
  the sparse cone counts), and so is a nested repository that `.gitignore` lists. The gate runs no `core.fsmonitor`
  program or git hook, and no `core.worktree`, `GIT_DIR` or other repository-selecting setting can point it at another
  tree or (`core.ignoreCase`) hide a file whose name differs only by case; a project directory below the repository top
  level is measured on its own subtree. The project directory is resolved through symlinks first, so a project reached
  through one is measured; a `.git` found on the way up must be a git directory or a `gitdir: <path>` file that points
  at one (anything else is refused, not walked past); `init` reads the baseline `HEAD` through the same pinned git and
  refuses (64) when it cannot (a repository with no commit says so); a path git rejects as invalid (a case variant of
  `.git`) is named in the refusal. A gitfile may end in CRLF or blank lines, as git reads it, and is read without
  following a symlink (a symlinked gitfile is refused). `iteration_files` and the reported file names are relative to
  the project directory, not the repository top.
- **Binary files count toward the cap**: a file git prints as binary counts at least one line per 50 bytes, so a
  small binary no longer counts as one line; a file over 1 MiB that git prints as binary counts by size only. The
  delta review is told to run `git --no-replace-objects diff --text`. Known limit: a hand-edited `.git/index` can make
  the gate under-count; it does not defend against forged git internals (the review and the coder's sandbox do).
- **The loop step tool gains `after-review`.** One call records the reviewers' dispatches, the pass, its findings
  (exit 5 and `circuit-breaker` when the same finding recurs on consecutive passes) and the findings the coder fixed,
  writes the per-pass diary line, and says whether to `open` again or `close`. A code loop's pass is refused (64, nothing
  written) unless the working tree is the one the last `after-code` measured; a repeat with other arguments is refused;
  a replay adds no second sighting to the findings ledger. The verdict must agree with the findings it lists (the
  Blocker and Major counts equal the listed findings, every finding names a severity, an approve lists none at or
  above the floor), the reviewers must be review agents and include what the pass's review mode requires, and `fixed`
  resolves only findings that were open before the call (others come back as `skipped`, and a status a person set is
  never changed). An approve is refused while an earlier finding at or above the floor is open and neither listed nor
  fixed, and a finding listed again at a stronger severity is raised. The step reads a loop state with a malformed
  history entry as unreadable. A failing error-log sink no longer turns exit 70 into a crash, and a stored severity floor that is an array is
  read as Major.
- **`somi-findings record` raises severity and normalises it; `record-pass` validates.** A finding seen again at a
  stronger severity is raised (the sighting notes it), never lowered; `blocker` is stored as `Blocker`, and any other
  severity is stored as given and shown as `Unrated`, which counts as at the floor. `record-pass` refuses (64) a verdict
  with a control character or over 60 characters and counts that are not non-negative numbers. In `after-review`,
  an unknown `fixed` id is refused, and the approve check looks only at findings sighted in this loop's run.
- **The loop step tool gains `close`.** One call ends the loop with `done` or `stopped-<reason>` (`max-passes-exceeded`,
  `diff-cap-exceeded`, `scope-expansion`, `circuit-breaker`, `user-stop`, `time-budget`), writes the closing diary entry
  (a note for `done`, a blocker for a stop, with the cap overrides folded in), marks the iteration's row `done` on a
  clean code loop and sets Last activity, and answers with the verdict, the cumulative diff, the dispatches (each host-
  chosen model named), the cap overrides and every open finding at or above the floor as `F-id: title`, including ones
  an earlier run of the iteration left. A `done` is refused, for a plan loop too, unless the last pass's `after-review` ended the
  loop clean; a plan loop's `done` returns the `awaiting-approval` Status line in `unwritten`, since the tool does
  not edit that field. A row it cannot mark comes back in `unwritten` and the loop still ends. `open` now marks a code
  loop's row `in-progress` when it starts or resumes it, so `close` makes the single move to `done`.
- **`somi-loop.mjs step <open|after-code|after-review|close|status>` runs the composite steps from the command line.**
  Arguments are `--flag value` (`--findings` and `--fixed` as JSON text, `--reviewers` comma-separated); the response
  is one JSON line on stdout and its `exit` is the exit code (0, 2, 3, 4, 5, 64, 65, 70), with nothing on stderr: a
  bad flag is refused 64 in the same JSON shape as any other refusal, and the flag is echoed cut and cleaned (as is
  the flag or subcommand name in the primitives' usage errors). An internal error (70) answers with the fixed text;
  its detail goes to `.somi/somi-state/loop/step-errors.log`, not to the stderr a model reads. The log is written
  only through real
  directories (the default state directory is walked from the project root without following a link), is never
  opened through a link or as a FIFO, and when a line would pass 64 KB it moves to `step-errors.log.1` (one
  generation, replacing what was there) and starts again; the error name and stack are cut before the line is made.
  A loop started by `init` can continue through the steps and the other way round. Every gate stop (max passes,
  diff cap, time budget) now carries `close_args`, as the circuit breaker does.
- **A finding passed to `after-review` may carry only `file`, `symbol`, `title`, `severity` and `confidence`.** Any
  other key is refused 64, so a model cannot hand the step a deep structure that ends in an internal error. A
  `close` resumed from a cursor finished by an earlier build reads the open findings from the ledger instead of failing.
- **`close` is exact about a stopped loop.** A loop stopped before its pass was reviewed names the last recorded
  verdict as that pass's (`verdict_pass`) instead of the in-progress pass's; the closing diary entry lists the open
  findings at or above the floor by id, and the note on them says whether to record them as follow-ups (a stop) or
  that they are still open at close (a done). A resumed `open` leaves a row a person marked `blocked` as it is
  and says so in `unwritten`; a history entry without a pass number is named by its verdict alone. The stop
  reasons and each step's argument table are frozen.
- **`finish` refuses a loop that is already over (64)** instead of rewriting how it ended. The statuses it accepts are
  unchanged. A loop state from an older build whose history holds a verdict over 60 characters or with a control
  character is unreadable to the step tool (the CLI used to accept it): finish it with `finish`, or edit the entry.
  A progress.md that the iteration reader refuses is now refused with the condition that failed. A findings-ledger
  save removes the temp files of killed saves that are over an hour old.

#### Measured

The `somi_loop` tool, against the run-card baseline (48 live draws, low tier, `reports/e376e98-vs-6cced12.md`):
**inconclusive on cost**, the primary metric (overhead 1.02, 0.64 to 1.33; the SoMi arm's own cost 0.89). On
`/code-loop` (S1) the main thread fell from 164k to 117k weighted tokens and from 24.5 to 16 turns, and the SoMi
draw from $0.046 and 180 s to $0.036 and 132 s (bare: $0.004, 21 s); the pre-registered bar was 13 turns. The rest
went to second passes (3 of 8 draws) and to progress.md edits made by hand after `close` in every draw. `/ship-loop`
(S2, S3) did not move. The quality guard is clear; L0 rises 1.0%.

With `close` writing those progress.md lines itself, an S1-only check (8 draws, `reports/75f886b-s1-check.md`, a
transcript check, not a rule verdict) meets the bar: main thread 13 turns and 99k weighted tokens, the SoMi draw
$0.033 and 149 s against bare $0.005 and 22 s.

## [4.0.1] — 2026-10-27 — fix: one global config for every project, merged with each repo's; config reads follow junctions and symlinks

### Fixed

- **One config for every project and session.** SoMi read only the project's `.somi/config.json`, so
  the same settings had to be copied into every repository, and 4.0.0's SessionStart hook wrote a
  fully pinned copy into each one. There is now a **global config** (`~/.config/somi/config.json`,
  `$XDG_CONFIG_HOME/somi/config.json`, `%APPDATA%\somi\config.json` on Windows, or the path in
  `SOMI_GLOBAL_CONFIG`; empty means none), and a project's `.somi/config.json` is merged over it:
  objects merge key by key, any other value replaces. A repo that overrides `cost.agents.somi-coder`
  and `cost.mapping.<host>.medium` changes exactly those two. Every reader uses the one loader
  (`scripts/lib/config-files.mjs`): the resolver, `somi_config` / `somi-config`, the loops' caps,
  `somi-check`, and the hooks' dependency and lockfile policy.
  - `somi-config set|unset|init --global` changes the global file (for the user to run: the
    `somi_config` MCP tool shows the merged config but writes only the project file). `show` reports
    both files and, for every pinned value, the file it came from (`from`).
  - The SessionStart hook writes no project default while a global config exists, and its
    security-reviewer notice reads the merged config. A project set over a global config starts
    from an empty file, not the full default.
  - The cost-lowering hook judges a project change merged over the global config, and asks before
    any file-tool write to the global config.
- **Config reads follow links.** A junction or symlinked `.somi`, or a linked config file, was
  refused (`somi_config show` failed with "a link"; a linked `config.json` failed every dispatch with
  exit 67). Reads now follow links and keep the checks that matter: a regular file once opened (a
  FIFO or device is refused without blocking), at most 64 KiB and 64 levels deep, no file text in any
  message; a link to
  a missing file is an error, not "no config". Writes are unchanged: `set`, `unset`, `init` and the
  SessionStart hook never write through a link, and SoMi's own state files (the persisted ceiling,
  the sizing record) still refuse one.

### Migration

- To use the global config in a repository that has a `.somi/config.json` written by 4.0.0's
  SessionStart hook, delete that file or reduce it to what the project really overrides: a full copy
  of the defaults masks every global value.

### Added

- **An overview page at <https://skathio.github.io/somi/>** (`site/`): the roadmap, the workflow, the
  cost system with a live resolver demo, the guardrails, the loop core and the measured results, for
  presenting SoMi. React and Tailwind, built with Vite; its own package and lockfile, not part of the
  npm package. Counts, the release list, the hook registrations, the agent tier table and Claude
  Code's tier→model map are read from the repo at build time; the hand-written content is tested
  against them, so a command, hook or agent added without the page following fails `ci`'s new `site`
  job. The page carries the SoMi icon (favicon, logo, link-preview image) and its red as the accent.
- **`site.yml` deploys the page**, through hashira's `static-webapp-ci` and `pages-deploy`. Run it
  by hand on `main` to deploy the page with no npm release; the release dispatch (`publish.yml`) also
  calls it after `publish`, so each release that reaches npm updates the page.
- **A release gate for the page:** `tests/scripts/lib/site-roadmap-gate.mjs` (run by
  `scripts/validate.sh`, so also by `publish.yml`'s `version` job) refuses a CHANGELOG release that
  `site/src/content/roadmap.json` does not cover.

## [4.0.0] — 2026-10-25 — feat!: a hard cost cap, `somi-` agent names with native dispatch, per-agent tiers in config, a sized `/ship-loop` and a usage measurement system

**Major — behaviour changes to cost resolution and to agent identity and dispatch, plus new commands
and tooling.** 3.1.x is merged in (the frontmatter gate and the `enforced` flag are unchanged; the
`somi_agent` tool stays but is no longer a dispatch path). Nothing below
claims a cost or speed saving the sealed rule did not call: the issue #40 changes measured
inconclusive on cost and time (ratios 0.88 and 0.79 on S1 to S3, intervals crossing 1), with the
quality guard clear; what moved is sizing (T1-proration no longer flips to `full`: 0 of 8 against 3 of 8)
and finished work on a security-sensitive task (S5: 6 of 8 draws fully green against 3 of 8). See the
measurement entry below.

### Changed — behaviour

- **Every specialist agent is named `somi-<name>`** (`somi-coder`, `somi-reviewer`, …: file stem and
  frontmatter `name`); the front door keeps the name `somi`, and slash commands and skills are
  unchanged. Hosts register plugin agents as `<plugin>:<stem>`, so the ids are `somi:somi-<name>`.
  The old bare names are not aliases: anywhere an agent is named (`cost.agents`, `somi_resolve`,
  `somi_agent_info`) they are unknown, and `somi_agent_info` answers with a "renamed" hint.
- **Agents start as the type the host registered, or not at all.** The dispatch procedure starts
  every agent as `agent_type` (`somi:somi-<name>`, now in `somi_resolve`'s result). The 3.1.0
  fallback (on `Unknown agent_type`, start a general-purpose subagent carrying the agent's text from
  `somi_agent`) is removed on every host; a refused type is a stop that names the agent, the type, the
  host and its reason. Claude Code and Copilot CLI dispatch natively (Copilot CLI checked against its
  own plugin loader, 1.0.70); VS Code Copilot Chat is not a supported dispatch host.
- **A change to `cost.mapping` needs the user**, like a lowering: which model a tier means cannot be
  ranked, so repointing `high` at a weak model used to pass silently. The PreToolUse hook asks;
  `somi_config` refuses it where no hook can ask.
- **Adopted from ponytail v5.3.2's own skills** (`ponytail` and `ponytail-review`, MIT), not only its
  release notes:
  - every reply that did work ends with one or two lines: what was skipped or not checked, and any
    risk the user must know (digest and `rules/50`);
  - `somi-coder` maps every place a change must reach (callers, fixtures, config, exports) and what it
    could break, fixes a bug once in the shared code, and marks a kept shortcut as
    `shortcut: <the limit>, <when to upgrade>`;
  - code-review findings add **If skipped** (what ships unfixed) and must name the concrete input or
    path. ponytail-review's fuller shape (a "check before you report" gate, numbered What this is /
    Problem / Fix findings, Lean and scale lenses) was tried and not kept: on the review-recall set
    (Haiku 5.5, 40 mutants, 10 clean diffs) it caught 35 mutants against 39 for the reviewer kept, and
    flagged 9 clean diffs against 8.
  L0 cost: +97 bytes on every prompt.
- **The cost ceiling is a hard cap, with per-agent overrides.** Before, an agent ran at the highest
  tier it declared that fit under the ceiling, and at its cheapest declared tier when none fit, so a
  `medium` session still ran high-only agents at `high`. Now an agent runs at its own
  `cost.agents` entry, or at the ceiling when it has none, and an entry wins even above the ceiling.
  An agent with no entry follows the ceiling even above the tier it was built for, so cost can rise
  as well as fall. The default ceiling is `medium`.
- **A default config is written at session start.** When a project has no `.somi/config.json`, the
  SessionStart hook creates one with `cost.ceiling: medium` and every agent pinned to its default
  tier (`somi-reviewer`, `somi-plan-reviewer`, `somi-architecture-reviewer`, `somi-test-strategist`, `somi-sdlc-reviewer`,
  `somi-designer`, `somi-atlas`, `somi-discovery-analyst`, `somi-refactor-designer` and `somi-security-reviewer` at `high`;
  `somi-coder`, `somi-planner`, `somi-refactorer`, `somi-pr`, `somi-incident` and `somi-impact` at `medium`). A project that
  already has a config is only read, never written; if its `somi-security-reviewer` tier is missing or
  below `high`, the hook prints one fixed notice. Without that file (for example a host where the
  hook does not run) the ten high-tier agents fall to `medium` under the default ceiling. The way
  back is a `cost.agents` entry of `high` for each of them; raising `cost.ceiling` to `high` is not
  the way, because it also lifts every unpinned agent.
- **Lowering needs you.** A change to `.somi/config.json` that lowers any agent's effective tier,
  the ceiling, or the `somi-security-reviewer` below `high` is held for confirmation by a PreToolUse
  hook; the `somi_config` tool refuses a lowering unless it runs from the plugin install.
- **Agents no longer declare `model:` or `cost:`.** A launch that skips the resolver (no `model`
  passed to `Task`) used to run at the agent's declared top-tier model; it now inherits the
  session's model, which closes a leak where pinned-`low` reviewer calls ran on the top tier. The
  agents' tier now comes from one shipped table (`scripts/lib/cost-defaults.mjs`) plus
  `cost.agents`. `scripts/validate.sh` fails the build on any `agents/*.md` that declares `model:`
  or `cost:`. On Copilot CLI, where the agent's own `model:` may have governed, the host's default
  model now applies.
- **Result fields.** `somi_resolve` and `somi-dispatch resolve` add `declared` (now the one default
  tier), `degraded` (the chosen tier is below it) and `tier_source` (`override` or `ceiling`).
  `ceiling_source` and `ceiling_origin` remain. A project's `cost:` left in an agent file is
  ignored.
- **Config read live, with precedence.** `cost.ceiling` is read on every dispatch: `--ceiling` flag,
  then `SOMI_COST_CEILING`, then the config, then a ceiling an earlier call set from the flag or env
  var, then `medium`. `config-stale` and `unknown` are no longer reported. The committed config is
  refused (exit 67) when it is a symlink, not a regular file, or over 64 KiB; unknown `cost.*` keys,
  bad agent names and bad tiers are 67.

### Added

- **`somi_agent_info`** (MCP, read-only): with no `agent`, the catalog of canonical agents, their
  registered aliases and default tiers; with a name or alias and a host, the canonical name, the alias
  matched, `agent_type`, the session ceiling and the tier and model a dispatch would get now, from the
  same resolver as `somi_resolve` with nothing written. Aliases live in one table,
  `scripts/lib/agent-registry.mjs`, which refuses a collision at start.
- **Model preference lists** (#35): a `cost.mapping` tier may name up to 8 ids in order;
  `somi_resolve` adds `model_candidates`, and dispatch passes the first one the host offers.
- **A model picker in `/somi-config`** (#34): one question per tier from the ids the session can see,
  saved with the new `set cost.mapping.<host>.<tier>` (and `unset cost.mapping.<host>`); offered on the
  first unenforced `high` dispatch of a session. On a host without hooks it hands you the commands
  instead of saving.
- **`somi-config show --host <host>`** (and `somi_config`'s `host`) warns when the host has no model
  mapping while any agent resolves to `high` (#36).
- The front door says once, on a `high` flow, when it orchestrates on a lightweight session model (#37).
- New gates: `tests/scripts/agent-names.sh` (names, prefix, no stale ids) and
  `tests/scripts/dispatch-line-gate.sh` (one canonical dispatch phrase, the requested-tier disclosure,
  no `somi_agent` stand-in) (#38).
- **`/somi-config`** (and the `somi_config` MCP tool) — read and change `cost.ceiling` and
  per-agent tiers from chat, with the lowering gate above.
- **`/ship-loop` sizes the work before it runs.** A new Stage -1 reads the request against the code
  and picks `trivial`, `small` or `full`; `trivial` and `small` stop at one human gate and skip
  planning, `full` is the previous flow unchanged. Escape: `SOMI_SHIP_LOOP_TIER=full` (set by the
  operator) or reply `full` at the gate. The rubric lives in the `somi-routing` skill's Size tiers
  section and `scripts/lib/size-tier.mjs` decides, with a drift guard between them. Work touching
  auth, crypto, secrets or PII (the `sensitive_core` signal), and work that cannot be shown free of
  them, is `full`; a downward override below that is refused. Work that only handles untrusted input
  is at least `small` and carries `security_lens`: the tier record keeps it, `somi-loop init` turns it
  into `review_min: security`, and every `/code-loop` pass is then reviewed by `somi-reviewer` and
  `somi-security-reviewer` together (the new `security` review mode) instead of the whole panel.
  Measured reason (issue #40): one undefined term, "untrusted-input boundary", sent the same
  80-line pure-function task to `full` in 7 of 16 recorded draws, where it cost $0.34–1.00 and fully
  passed 3 of 7 times, against $0.04–0.38 and 9 of 9 at `small`. The term is now defined: data
  entering from outside the process or reaching a sink, not argument checks in an in-process
  function. `scripts/somi-tier.mjs` (`resolve`,
  `approve`) and the `somi_tier` MCP tool run the same decision; `scripts/somi-loop.mjs init`
  refuses a brief-only work item without the approval stamp. The `somi_tier` tool advertises the
  rubric's exact signal ids and `resolve` lists keys it does not recognise, so a weaker model can
  correct invented names; Stage -1 loads the routing skill first. The thresholds (100 production
  lines, 6 files, 2 modules) are provisional.
- **Plans no longer split work finer than one reviewable change** (issue #40). The planner merges
  iterations that touch the same files and together fit the loop's diff cap unless it states why the
  split pays for another coder and review pass; plan-review reports an unjustified split (Minor, Major
  at three or more). A recorded `full` run had planned an 80-line one-file task as five iterations.
- **Repair passes re-review the fix, not the whole iteration** (issue #40). From pass 2,
  `somi-loop review-scope` gives the generalist reviewer the change since the last reviewed tree
  (`git diff <from> <to>`, untracked files included) plus the open findings to re-check; pass 1 and
  the last allowed pass are reviewed in full, and the security lens and the panel always read the
  whole iteration. `record-pass` stores each reviewed tree, built through a throwaway copy of the index
  so the caller's index is untouched. `code_loop.review_scope: full` (or
  `SOMI_CODE_LOOP_REVIEW_SCOPE=full`) restores full re-review. Measured on 4.0.0: delta review ran in 2 S1 draws and both passed
  every hidden test, so `delta` stays the default on that small sample.
- **Loops record what each agent was dispatched with** (issue #40). `somi-loop record-dispatch
  --agent <name> [--host <host>]` re-resolves the agent through the same resolver as `somi_resolve`
  and appends `{pass, agent, host, tier, degraded, model, enforced, ceiling, reason}` to the loop
  state; `finish` lists them, and `/code-loop` and `/plan-loop` record every start and name each
  `enforced: false` one in their summary. The entry is SoMi's decision, never the caller's claim;
  which model a host ran when nothing was enforced stays invisible to a plugin.
- **`/ship-loop` can stop on time, not only on passes** (issue #40). `ship_loop.max_minutes` (or
  `SOMI_SHIP_LOOP_MAX_MINUTES`) sets a wall-time budget; `somi-loop run-start` records the run's start
  once the slug is known (a resumed run keeps it), and every later `pass` of any plan or code loop on
  that slug exits 4 (`time-budget`) once the budget is spent, so the stop needs no orchestrator to
  watch the clock. Unset by default. A spend budget in money is not possible: a plugin cannot see
  what a session has cost.
- **A usage and speed measurement system** (`docs/USAGE-BENCHMARK.md`, `benchmarks/usage-speed/`).
  L0 counts the bytes of instruction text injected for each standard scenario; L1 times hooks,
  scripts and an MCP round trip locally; L2 runs paired live draws with and without SoMi. A
  pre-registered rule (version 1, sealed) turns two baselines into better, worse, inconclusive or
  inconclusive-guarded, using a ratio of medians with a 90% bootstrap interval, a minimum effect per
  layer and a quality non-inferiority guard. The first baseline was recorded on the pre-4.0.0
  commit with the low tier and every agent pinned. The low-tier model alias has since moved to a newer
  model, so that commit was recorded again next to the release candidate
  (`baseline-8c44e2d-rerecord.json`, `baseline-1c32277.json`, report
  `reports/1c32277-vs-8c44e2d.md`): L2 cost overhead ×1.01 [0.80, 1.38] and time ×1.09 [0.88, 1.32],
  both inconclusive; L0 ×1.023, worse; L1 inconclusive; quality guard clear. The live driver now also
  resumes `/ship-loop`'s Stage -1 gate when the model lays it out as a list, and counts tokens and turns
  per CLI call (they were over- and under-counted on draws that wait on background agents; both 4.0.0
  baselines were re-derived from their transcripts). The issue #40 changes have their own report
  (`reports/f4e7cc1-vs-1c32277.md`, `baseline-f4e7cc1.json` is the new reference) and two opt-in
  scenarios, S5 (security-sensitive) and S6 (a migration), plus a T1 sizing probe. Not measured:
  `/code-parallel` (no parallel-eligible fixture yet), human effort, escaped defects. Limits: live L2 resolves only changes of roughly
  50% or more; one scenario (T1) is reported as a distribution, not a ratio; it cannot certify
  quality equality. The drivers and tests live under `tests/` and `benchmarks/` and are not shipped.

### Fixed

- **Repo-awareness never echoes a hostile folder name into the model's context**: a nested
  CLAUDE.md/AGENTS.md path is listed only when every segment is a plain name, otherwise it is counted;
  the scan is bounded by an entry budget and a 1 s deadline (the class ponytail 5.1.1 fixed).
- **The write guards fail closed on Copilot CLI's file tools.** Copilot CLI runs SoMi's hooks, but
  its create tool arrives as `Write` with `tool_input.path` and its apply_patch as `Edit` with the raw
  patch text; the secret-write and protected-path guards read only `file_path` and let both through
  (a `.env` was written in a live run). A shared `writeTargets` reads all three shapes, the guards
  check every target and refuse a write whose target cannot be read, the cost guard asks before a
  Copilot-shaped write to `.somi/config.json` or the persisted ceiling, and the audit log records the
  paths. Verified live on Copilot CLI 1.0.103 after the fix (`.env` refused; ordinary edits pass).
- **`somi_config` refuses lowerings and remaps on Copilot CLI** (`COPILOT_PLUGIN_ROOT` set): Copilot
  also sets `CLAUDE_PLUGIN_ROOT`, which the tool took to mean "a hook can ask", but it names the tool
  `somi-somi_config`, which the hook's matcher does not catch.
- The convergence-runner test diffs the set of live `somi-eval-src-*` worktrees instead of a
  repo-wide count, which flaked (#39).
- **A hook no longer hangs on an audit path that cannot be created** (a `SOMI_AUDIT_LOG` under
  `/proc`): directory creation is bounded and the hook fails fast.

### Migration

- Rename any agent you name yourself: `cost.agents.security-reviewer` becomes
  `cost.agents.somi-security-reviewer`, and so on. A `.somi/config.json` written by a 4.0.0
  pre-release with the old keys is refused (exit 67); rename the keys or delete the file and let
  SessionStart write the default. Copilot users who selected a specialist agent by its old name
  select `somi-<name>` (or the `somi` front door).
- Projects with a `.somi/config.json` keep it untouched; add `cost.agents` entries for any agent
  you want to stay above the `medium` ceiling.
- Custom agents you added under `agents/` need an entry in `cost.agents` (an agent file with no
  default-table entry is refused with exit 66 when dispatched).
- Anything that read `cost:` or `model:` from agent frontmatter must read `somi_resolve` instead.

## [3.1.1] — 2026-10-05 — fix: unenforced cost tier reported as dispatched on Copilot

**Patch — bug fix** ([#32](https://github.com/skathio/somi/issues/32)). On Copilot `somi_resolve`
returns `model: null` for every tier (no shipped mapping), so a `cost: high` agent such as
`designer` ran on the host's medium-cost model while its briefing said `dispatched at cost: high`.
The user was told nothing.

### Fixed

- **`somi_resolve` reports whether the tier is enforced.** The result gains `enforced: boolean`,
  true only when a concrete model id was resolved from a mapping (the shipped table or the
  project's `cost.mapping`), and a `reason` string when it is false (for example `no model mapping
  for host copilot (set cost.mapping.copilot with low, medium and high ...)`). Existing fields are unchanged. Same output from the MCP tool and the CLI.
- **A briefing never claims an unenforced tier.** The dispatch skill, every command and agent that
  names the cost line, and the front door now state `dispatched at cost: <tier>` only for enforced
  dispatches, and `requested cost: <tier> (not enforced: no mapped model)` otherwise. For a
  high-tier agent dispatched unenforced the orchestrator is also instructed to print one
  user-visible notice per agent type per session, naming the fix (map all three tiers under
  `cost.mapping.<host>`, since a host named there replaces its whole tier map). That notice is a
  prompt instruction, not something the code guarantees.
- **Low-tier trimming is unchanged without a mapping.** `coder`, `planner` and `refactorer` take
  their "Running at `low`" trim from either `dispatched at cost: low` or `requested cost: low`: the
  trim is about the procedure, not the model, so a `low` ceiling keeps trimming on Copilot.
- **Which rule wins on a null mapping is now stated:** a `cost.mapping` entry in
  `.somi/config.json` (it counts as the user naming the model), then the host's "do not set
  `model`" guidance, then the soft pick-strongest-visible.
- **Docs:** `docs/USAGE.md` gains "Pinning models per tier on Copilot" with an example
  `cost.mapping.copilot` block, and says `cost.ceiling` is an upper bound, not a model request.

Not changed: with no mapping nothing pins a model, and the agent still runs on whatever the host
gives it. This release makes that visible; it does not pick a model or prompt for one. Unenforced
medium- and low-tier agents get only the briefing line, not the notice. A guided model picker,
ordered preference lists and a `validate.sh` warning remain follow-ups.

No migration action required. To pin models on Copilot, set `cost.mapping.copilot`.

## [3.1.0] — 2026-10-02 — fix: SoMi agents unusable on GitHub Copilot

**Minor — one new MCP tool, plus fixes** ([#30](https://github.com/skathio/somi/issues/30)).
On GitHub Copilot the front door could not start SoMi's agents, for three reasons.

- **Invalid YAML frontmatter.** Copilot rejects frontmatter that Claude Code tolerates, and
  skipped `designer`, `refactor-designer` and `reviewer` with "mapping values are not allowed".
  Their `description:` values contained an unquoted `: `, as did `commands/atlas.md`,
  `commands/design.md` and `commands/ship-loop.md`. `commands/atlas.md`'s `argument-hint:` started
  with `[`. The `argument-hint:` of `/review`, `/security-review` and `/architecture-review`
  contained ` #`, which YAML reads as a comment, so everything after `<PR` was silently dropped.
  All are now quoted.
- **A real frontmatter gate.** `scripts/check-frontmatter.mjs` replaces `validate.sh`'s "a line
  starts with `---`" check. It requires flat `key: value` frontmatter and fails the plain-scalar
  forms YAML rejects or truncates. It is a targeted check, not a YAML parser, which keeps the suite
  zero-dependency; every file it passes also parses with PyYAML.
- **New `somi_agent` MCP tool.** Copilot's subagent tool accepts only its built-in agent types
  (`Unknown agent_type: coder`), so plugin agents cannot be started by name there. `somi_agent`
  returns an agent's instructions without frontmatter. When the host rejects an agent type, the
  `somi-dispatch` skill (§5, step 5) now starts the built-in general-purpose subagent with that text
  and the resolved model. This keeps a reviewer's fresh context, which running the role inline
  would lose. `somi_command` and `somi_skill` now share one reader with it, with the same name
  allowlist and unchanged messages.
- **`model: null` on Copilot is expected**, because SoMi ships no Copilot model mapping. The
  dispatch skill now says that the host's own "don't set a model" instruction wins over its
  visible-model pick, and that `cost.mapping` is how to bind tiers to models.
- **Docs:** `docs/PLUGIN.md` lists `somi_agent` and notes that a second install under
  `~/.vscode/agent-plugins/` is skipped by Copilot.

Not verified on a real Copilot host: whether general-purpose subagents there accept the `model`
argument.

No migration action required.

## [3.0.1] — 2026-10-01 — fix: agent dispatch failing on Windows checkouts with CRLF line endings

**Patch — bug fix** ([#28](https://github.com/skathio/somi/issues/28)). On a Windows clone with
`core.autocrlf=true`, every agent file was checked out with CRLF line endings. The resolver behind
`somi_resolve` and `scripts/somi-dispatch.mjs` split frontmatter on `\n` only, so the `---\r`
delimiter never matched and every agent failed with exit 66, "declares no `cost:` in its
frontmatter". The front door could start no agent.

- **Resolver:** `scripts/lib/dispatch-resolver.mjs` splits frontmatter on `\r?\n`. A regression
  test in `tests/scripts/somi-dispatch.sh` resolves an agent from a CRLF copy of the install.
- **`.gitattributes`** (new): `* text=auto eol=lf`, so checkouts get LF on every OS.
- **`scripts/validate.sh`:** its three frontmatter `awk` parsers strip a trailing CR, so the
  validator gives the same verdict on a CRLF checkout.

The runtime hooks already split on `\r?\n` and were unaffected.

No migration action required. An existing Windows clone keeps its CRLF files until they are
re-checked out; the resolver fix covers it either way.

## [3.0.0] — 2026-10-01 — feat!: agent cost tiers and a front door that dispatches

**Major — 3.0.0.** Breaking: the cost-tier model, command frontmatter and `/refactor` changes listed
under `somi-3-0-rework` below (each with migration steps), and `skills/test-strategy/` renamed to
`skills/testing-playbook/` (the `/test-strategy` command is unchanged). Per `docs/VERSIONING.md`, a rename is MAJOR
regardless of how narrow the observable break is.

**Migration**: if you invoke the *skill* by name, use `somi:testing-playbook`. If you use the
`/test-strategy` **command**, nothing changes.

**The standalone `/somi` command stays removed** (since 2.2.1): there is no `commands/somi.md`, and
the catalogue is 24 commands. The status dashboard lives in the `somi` agent (a bare `@somi`), which
also strips its own leading `/somi`/`@somi` marker before recognising a command, so
`@somi /ship-loop feature` runs `/ship-loop`. 3.0 keeps its own front-door dispatch (each command's
procedure runs live and every agent starts through `somi_resolve`), superseding 2.2.2's inline
persona mechanics.

Three work items, each with a full `.somi/` artifact set.

### `context-economy-overhaul` — deliver the ruleset, and stop the digest drifting

- **Ruleset delivery into consuming projects** (`rules/CLAUDE.md`, `skills/rules/`,
  `hooks/user-prompt-submit/inject-workflow-context.mjs`, `hooks/lib/common.mjs`) — the rules now
  reach a session by a documented path rather than by assumption, and `docs/RULES.md` describes how.
- **Digest drift made unrepresentable** (`scripts/generate-digest.mjs`, `scripts/check-links.mjs`,
  `scripts/validate.sh`) — five new CI guards, plus version fan-out and dead-link checks.
- **`/design` gains `WebSearch`** with a narrowed research boundary.
- **Removed a false read-only claim** from the agent/rules surface.
- **BREAKING** — `skills/test-strategy/` renamed to `skills/testing-playbook/`. The
  `/test-strategy` **command** is unchanged and still works; only the skill directory moved.
  Nothing in the repo references the old skill path.
- Closed on a **negative result**, deliberately: its phase 4 established that a model judge cannot
  deliver the ≥99% per-draw consistency its error budget assumed. That finding is what motivated
  the work item below.

### `eval-corpus-rebuild` — rebuild the corpus on executed criteria; add a convergence gate

- **The judge machinery is deleted.** Gating now rests on complete enumeration over closed input,
  never pattern search over open-ended content (**D11**). `judge()` survives only as an opt-in
  `--report` pass (**D7**).
- **New convergence gate for `/code-loop`** — `tests/evals/convergence.mjs` plus an
  `eval:convergence` npm script. Loops are measured on **cost** (passes-to-approve), never outcome
  (**D1**, **D10**): a three-way cap-breach extractor, a zero-dependency tie-conditional
  Mann-Whitney (**D3**, **D5**), a four-state verdict, and a live-draw driver with resumable
  per-draw sharding.
- **Coverage tiering** (**D8**) — 4 gated commands, 20 in a zero-model-call smoke tier;
  `docs/EVALS.md` states coverage for all 24, every derived number pinned to its source.
- **`scripts/somi-loop.mjs`**: the diff cap now counts untracked files. It previously read 248
  against a true 503, because `git diff` cannot see a file git has never been told about — so a
  new file cost nothing against the cap until someone ran `git add`.
- **New finding, `D12`**: `task02-code` cannot carry a convergence signal — five live draws
  returned mean 1.0, sd 0.0, `d = 1/sd` undefined. The gate itself is sound and verified against
  synthetic arms with real variance; what is missing is a fixture with room to vary.
- `tests/scripts/eval-runner.sh` 46 → **379** checks; new `tests/scripts/convergence-runner.sh`
  at **89**. Every acceptance point mutation-verified.

### `somi-3-0-rework` — cost tiers on agents, a front door that dispatches, and bloat gates

**BREAKING**, with migration:

- **MAX/ECO vocabulary is retired** for a `cost:` field (`low` / `medium` / `high`). If you extended
  SoMi with your own agents, replace any MAX/ECO wording and declare `cost:` on the agent.
- **Commands declare neither `cost:` nor `model:`**; agents do. A command runs on the session's model
  and starts its agents at their own declared tier. `scripts/validate.sh` fails a command that
  declares either field. Custom commands: delete both lines and put the tier on the agent they start.
- **`cost:` is a capability set** — every tier the agent can honestly run at (`medium, high`), not one
  value. The highest tier at or below the session ceiling is selected.
- **The session ceiling selects; it never blocks.** An agent that only declares `high` still runs at
  `high` under a `medium` ceiling. There is no "never high, full stop" setting yet. Set the ceiling
  with `SOMI_COST_CEILING`, `--ceiling`, or `cost.ceiling` in `.somi/config.json`.
- **Agents run at the resolved tier, not their frontmatter `model:`**, on every entry path.
- **`/refactor` is surgical only**; the large-refactor scoping mode is now `/refactor-design`
  (agent `refactor-designer`).

**What changed:**

- **The `somi` front door runs commands itself** instead of telling you which one to run. It follows
  each command's own steps in the conversation, so checkpoints (`/plan`'s decisions, `/pr`'s
  confirmation, `/incident`'s framing) stay with you on every host, and starts each agent through
  the resolver. A `low` ceiling is announced once, with where it came from (CLI, env, project config
  or saved state).
- **Resolver as a bundled MCP server** (`scripts/somi-mcp.mjs`; tools `somi_resolve`, `somi_command`,
  `somi_skill`), registered in `.claude-plugin/plugin.json` and `mcp.json`, so no prompt needs SoMi's
  install path. `scripts/somi-dispatch.mjs` is the CLI form. Map your host's models to tiers with
  `cost.mapping` in `.somi/config.json`; without a mapping the front door picks from models it can
  see and says so. Untrusted input (agent names, project folder, committed config) is validated.
- **`skills/somi-dispatch`** is the single "how to start an agent" procedure every command uses.
- **New agents** `atlas`, `impact`, `pr`, `incident` (commands that did their own work now delegate),
  and `plan-reviewer` / `sdlc-reviewer` with skills `plan-review` / `sdlc-process`, seated in
  `/review-panel` (now six lenses).
- **`low` is a working tier** for `coder`, `planner` and `refactorer` (reduced depth, disclosed);
  reviewers and `impact` stay off it — a weaker judge gives a false pass.
- **Small tasks need no plan**: "trivial" is defined once in `skills/somi-routing`, and `/code`
  proceeds without a work item when a request meets it. The coder climbs a Decision Ladder before
  writing new code.
- **`/ship-loop`'s mandatory checkpoint** is now `HUMAN_CHECKPOINT_BRIEF_HANDOFF`: it fires when a
  brief exists, before planning consumes it (after `/plan-loop` on a cold start).
- **Gates**: no references into the gitignored planning folder in shipped code, tests or docs;
  per-kind file-size budgets (prompts 300, `.mjs` 500, `.sh` 800) with a tracked exceptions ledger
  that cannot grow; the diary compacts itself on write; `progress.md` no longer copies the diary;
  the DoD template requires each criterion to state its evidence.

**Known limitations:** the front door has been verified by automated tests only — one run on a real
host is outstanding, and Copilot CLI does not document per-call model selection. Commands still
locate `scripts/somi-loop.mjs` relative to the install root, which a consuming project cannot always
resolve (they fall back to manual tracking).

## [2.2.2] — 2026-07-27 — fix: the `somi` front door collapsing every command into a single persona

**Patch — bug fix.** Running `@somi /ship-loop <problem>` on GitHub Copilot executed no agents at
all: planning, coding, and reviewing were done by one undifferentiated `sonnet` pass, and the
`planner` / `coder` / `reviewer` personas — plus the fresh-context review boundary — silently
vanished. Three compounding defects in `agents/somi.md`:

- **Composite commands had no defined behavior.** Step 5 offered exactly two cases — "no paired
  agent" (run inline) and "one paired agent" (adopt it). But `/ship`, `/ship-loop`, `/plan-loop`,
  `/code-loop`, `/code-parallel`, `/review-panel`, `/upgrade`, `/release-readiness`, and `/adopt`
  orchestrate **several** agents across stages and match neither case. (The file's own worked
  example even noted `/ship-loop` "has no single paired agent" and then routed it to a case that
  didn't cover it.) Step 5 now has a third case: walk the command's stages in written order and run
  each delegation as its own pass under its own persona, announced, never merged.
- **A blanket "never emit a `Task` call — there are no sub-agents on Copilot."** This contradicted
  the rest of the repo, which only ever claims **concurrency** is unavailable and mandates
  sequential execution anyway — `/review-panel`: "never drop a lens to save a round trip";
  `/code-parallel`: "do not fake it." Replaced with the actual rule: prefer a real sub-agent `Task`
  where the host supports one, otherwise run the same agents sequentially inline. Skipping an agent
  is never an option.
- **The MAX check tested the wrong layer.** Step 4 diverted only the three commands whose own
  frontmatter is `opus` (`/design`, `/discover`, `/atlas`), so every command that *Tasks* an `opus`
  agent — `/review`, `/refactor`, `/security-review`, `/architecture-review`, `/test-strategy`,
  `/code-loop`, `/plan-loop`, `/release-readiness` — was adopted at `sonnet` with no signal, despite
  the file claiming a MAX persona is never adopted under `sonnet`. MAX agents now still run (skipping
  them would make `/review` unreachable from the front door) but must be **declared** at the stage
  that adopts them.

Also declared rather than hidden: inline review is **warm-context** (adopting `reviewer` right after
being `coder` loses the cold-context property `/code-loop` requires), and must be re-derived from the
diff and artifacts on disk, never from recollection of writing the code.

**Cleanup in the same pass** (`agents/somi.md`, 247 → 193 lines despite the additions above):

- **Removed 8 dangling `D2`–`D6` references.** They pointed at nothing in the repo, and collided
  with SoMi's established convention where `D<n>` means a numbered decision in a work item's
  `decisions.md` (`agents/planner.md`, `agents/reviewer.md`, `commands/pr.md`, `docs/USAGE.md`).
- **Removed the vestigial "Mode 2 — Router" section** — 11 lines restating Step 2, and describing
  the outcome as "recommend" (the deleted command's behavior), contradicting Steps 3–5's dispatch.
  Renamed the orphaned "Mode 1" to "The status dashboard."
- **Removed the "Failure modes to avoid" list** — seven bullets restating steps stated imperatively
  above, two of which addressed a maintainer editing the file rather than the agent running it.
- **Trimmed the maintainer note** from ~24 lines to 8, dropping the 2.2.1 bug retelling already
  carried by this changelog and `docs/AGENTS.md`, and the step-header meta-commentary.

**Docs** — `docs/AGENTS.md` and `docs/PLUGIN.md` no longer claim Copilot "has no sub-agents"
(`docs/PLUGIN.md` cited a parity caveat that actually says *concurrent*); both now describe the
staged-persona behavior. `skills/somi-routing/SKILL.md` says "Route to" rather than "Recommend",
matching its only remaining consumer.

No migration action required.

## [2.2.1] — 2026-07-27 — fix: GitHub Copilot's `/somi` command swallowing explicit command invocations

**Patch — bug fix.** On GitHub Copilot, an invocation like `/somi ship-loop feature` was being
misread as an explicit `/somi` (the Mode 2 router), which only **recommends** a command and never
runs one — so `ship-loop` never actually invoked `/ship-loop`. Root cause: `somi` named two
coexisting surfaces (the `agents/somi.md` persona and the standalone `commands/somi.md` slash
command), and Copilot always addresses the agent with a leading `/somi`/`@somi` token — that
token was indistinguishable from the user's own explicit `/somi` invocation, so every message got
permanently short-circuited into the recommend-only router.

- **Removed `commands/somi.md`** and its `commands` entry in
  `.copilot-extension/extension.json`. There is no more standalone `/somi` command.
- **`agents/somi.md`** now absorbs both of the removed command's modes directly: bare
  invocation renders the status dashboard (formerly Mode 1); free-form text classifies and
  dispatches via [`skills/somi-routing/SKILL.md`](skills/somi-routing/SKILL.md) (formerly Mode
  2, now adopt-inline rather than recommend-only, matching the agent's existing classify-and-run
  behavior). Step 1 now strips the leading `/somi`/`@somi` marker before recognizing commands, so
  `/somi ship-loop feature` correctly proxies to `/ship-loop` with argument `feature`.
- **`scripts/validate.sh`** no longer asserts `commands/somi.md` exists.
- **Docs** — `docs/AGENTS.md`, `docs/PLUGIN.md`, `docs/COMMANDS.md`, `docs/USAGE.md`,
  `docs/SKILLS.md`, `docs/EXTENDING.md`, `docs/INSTALL.md`, `README.md` updated: no more `/somi`
  command, no more `somi` agent / `/somi` command coexistence.

**Claude Code impact**: Claude Code never invoked the `somi` agent (direct commands already
select the right agent there), so the standalone `/somi` status-dashboard-and-router is simply
gone on that host with no equivalent replacement — the direct commands (`/plan`, `/review`, …)
remain the entry points. This is shipped as a patch because the fix removes a broken, conflicting
duplicate rather than changing any command's or agent's intended contract; the underlying
capability (dashboard + router) is preserved in full on GitHub Copilot, where it actually matters.

## [2.2.0] — 2026-07-23 — feat: `somi` front-door agent for GitHub Copilot + shared routing skill

**Minor — additive.** Removes GitHub Copilot's forced "which of SoMi's 9 agents do I need?"
choice with one selectable default.

- **New agent: `agents/somi.md`.** Per incoming message: proxies an explicit non-`/somi`
  command, passes `/somi` through verbatim, or classifies free-form intent against the new
  routing skill and carries the matched SoMi flow inline (adopt-inline — no sub-agent `Task`,
  since Copilot has none). MAX flows (`/design`, `/discover`, `/atlas`) are routed to their direct
  command rather than adopted under this agent's `sonnet` tier. Copilot-scoped by design;
  Claude Code users are nudged to the direct commands, where this agent adds no value.
- **New skill: `skills/somi-routing/SKILL.md`.** The canonical problem-shape → command
  classification table, extracted from `commands/somi.md` and now shared by `/somi`'s Mode 2
  and the new agent's classify step — one edit site instead of two that could drift. Indexed
  in `docs/SKILLS.md`.
- **`commands/somi.md`** — Mode 2 shrinks to reference the shared skill; Mode 1/Mode 2
  user-facing behavior is unchanged.
- **Docs** — `docs/AGENTS.md`, `docs/PLUGIN.md`, `docs/COMMANDS.md`, `docs/EXTENDING.md`
  updated to reflect the new agent and the `somi` agent / `/somi` command coexistence.

No migration action required — purely additive; no existing command, agent, hook, or rule
changed behavior.

## [2.1.0] — 2026-07-16 — feat: reasoning-craft mindset kernel — executable detectors, not adjectives

**Minor — additive.** Converts SoMi's craft guidance from adjectives ("direct, specific, brief")
into executable mechanisms every agent actually runs.

- **New skill: `skills/reasoning-craft`.** The full mechanism catalog — 3 ordered pre-write parses
  (trajectory, shape, verify), 4 mid-generation detectors (drift, hedge, horoscope, deletion),
  metaphor/axis discipline, and stakes→directness voice calibration — each with concrete
  before/after examples and a worked trace. Indexed in `docs/SKILLS.md`.
- **New always-on digest rule.** One dense, ≤150-word "Reasoning craft" bullet, byte-identical in
  `rules/CLAUDE.md` and `AGENTS.md` (dual-host parity), plus a skill-trigger line in `rules/CLAUDE.md`'s
  "When to invoke skills" section. Zero diff to `rules/50-collaboration.md` or any `agents/*.md`
  file — this adds a gap in the existing collaboration rules, it doesn't restate or fork them.
- **New regression check** in `scripts/validate.sh`: fails loudly, naming the skill, if any
  `skills/*/SKILL.md` lacks a matching `docs/SKILLS.md` index row.

No migration action required — purely additive; no existing command, agent, hook, or rule changed
behavior.

## [2.0.2] — 2026-07-14 — fix: `somi-findings.mjs record` crashed instead of erroring cleanly on an unreadable stdin

**Patch — bug fix.** A library consumer running under GitHub Copilot on Windows hit a raw,
uncaught-exception crash ("stdin is not a tty") instead of a clean error message.

- **`scripts/somi-findings.mjs`'s `record` subcommand now handles a failed stdin read.** Every
  documented invocation (`commands/review.md`, `commands/code-loop.md`, `commands/plan-loop.md`,
  `commands/review-panel.md`) pipes JSON in (`echo '<json>' | node scripts/somi-findings.mjs
  record …`); if an agent host reconstructs that pipeline differently — as happens on
  Windows, where a synchronous read of a TTY console handle throws `EAGAIN` instead of blocking
  (a known Node/libuv limitation, unlike POSIX) — `fs.readFileSync(0)` threw, and that throw had
  no try/catch, so it escaped as a raw stack trace (exit `1`) instead of the script's own
  `die()` convention (a one-line message, exit `64`) that every other error path here already
  uses. The read is now guarded the same way; a failure produces `somi-findings: failed to read
  stdin — findings must be piped in as a JSON array` instead of a crash.
- The sibling call site (`hooks/lib/common.mjs`'s `readPayload()`, used by every hook) was
  checked and was already safe — no change needed there.

No migration action required; this only affects the error path taken when stdin can't be read.

## [2.0.1] — 2026-07-13 — fix: runtime state and project overrides under `.claude/` instead of `.somi/`

**Patch — bug fix.** Consumers of the plugin were getting SoMi-owned, project-local assets created
under `.claude/` instead of `.somi/`. Fixed, in code and in every doc that documented the old paths:

- **`audit.log`** — `hooks/lib/common.mjs`'s default (and the vendored reference
  `.claude/settings.json`'s `SOMI_AUDIT_LOG`) now resolve to `.somi/audit.log`, not
  `.claude/audit.log`.
- **`somi-state/`** (loop state, context-injection signature) — `scripts/somi-loop.mjs` and
  `hooks/user-prompt-submit/inject-workflow-context.mjs` now default to `.somi/somi-state/`, not
  `.claude/somi-state/`.
- **`99-overrides.md`** — the project's escape-hatch file now defaults to
  `.somi/rules/99-overrides.md`, not `<project-root>/rules/99-overrides.md`. SoMi has two host
  surfaces (Claude Code, GitHub Copilot), so a project-root `rules/` or a `.claude/`-rooted path is
  ambiguous and collides with the plugin's own install layout; `.somi/` is host-neutral and already
  the documented home for every other project-local SoMi artifact. `commands/adopt.md` (the only
  place that writes this file today) is updated accordingly; `rules/99-overrides.md` in the plugin
  source remains the starter template `/adopt` scaffolds from.

No migration action is required for new installs. Projects with existing `.claude/audit.log` or
`.claude/somi-state/` from a prior install may delete them (or leave them — SoMi will not read from
or write to them again) once this version is picked up.

## [2.0.0] — 2026-07-10 — portable Node runtime (jq-free, bash-free, Windows-capable, Copilot-native)

**This is a MAJOR release** (breaking — see below). SoMi's entire deterministic runtime — the loop-state
engine, findings ledger, working-tree guard, and all 8 hooks + the shared lib — was ported from
`bash`+`jq` to **zero-dependency Node** (`.mjs`, stdlib only). The motivation: corporate networks
often block installing `jq`, and `bash` is not native on Windows; both are removed. Every `.mjs` was
proven byte-parity against its retired bash original via an expanded golden-fixture corpus (152 cases),
and the security-critical `block-dangerous-bash` port passed a mandatory `security-reviewer` gate
(which caught and fixed two `deny→allow` under-gates before they shipped). The bash originals are
deleted; the Node sources are what Claude Code, the vendored install, `npx somi-check`, and `npm test`
now run.

### Breaking changes

- **Every shipped script/hook is now `.mjs`, not `.sh`.** The retired `.sh` sources under `scripts/`
  and `hooks/` are **deleted**. Consumers who reference a bash source **by path** must repoint:
  - `scripts/somi-check.sh` → `scripts/somi-check.mjs` (the `bin` and the documented
    `ln -s … .git/hooks/pre-commit` are updated; `somi-check.mjs` carries a `#!/usr/bin/env node`
    shebang and is executable, so the symlink path still works).
  - The 8 hook `.sh` and `hooks/lib/common.sh` are gone; anyone wiring a hook by direct `.sh` path
    must use the `.mjs`. **The documented install paths are unaffected and continue to work**: the
    plugin auto-merges `hooks/hooks.json` (`${CLAUDE_PLUGIN_ROOT}`), the vendored install uses
    `.claude/settings.json` (`${SOMI_VENDOR_ROOT}`), and both now invoke `node …/*.mjs`.
  - **Migration**: if you install via the plugin marketplace or the vendored `.claude/settings.json`,
    **no action** — the paths are internal and already updated. Only repoint if you hand-wired a
    somi `.sh` by its literal path (custom pre-commit symlink, bespoke `hooks.json`, a script that
    `source`d `hooks/lib/common.sh`): swap the `.sh` for the same-named `.mjs` and invoke it with
    `node`. **A `node` runtime is now required** where a POSIX shell + `jq` used to be.
- **SessionStart no longer surfaces nested instruction files inside `.git`/`node_modules`/`.somi`/
  `vendor`.** The bash prune was non-functional (GNU `find`'s `-mindepth 2` suppressed `-prune`); the
  Node port makes it fire as documented. A third-party `CLAUDE.md` inside `node_modules/` is no longer
  injected as if it were the repo's own convention. (decision D6)
  - **Migration**: if you actually relied on a nested `CLAUDE.md`/`AGENTS.md` (e.g. inside a vendored
    dependency) being surfaced at session start, move or symlink it to the repo root — only root-level
    and non-pruned subtrees are injected now.
- **UserPromptSubmit now detects bare-backtick `` `in-progress` `` status lines** — the format
  `/plan` actually generates — so more work-item context surfaces at prompt time than before. Bounded
  and empirically checked against false positives (1 match in a 1255-line `progress.md`). (decision D7)
  - **Migration**: none required — this is additive context injection. If a `progress.md` surfaces
    more than you want, mark completed items so they no longer read as `` `in-progress` ``.

### Removed

- **The `jq` runtime dependency.** No shipped script or hook invokes `jq`; JSON is handled by the Node
  standard library.
- **The `jq` + `shellcheck` CI/validation install.** `scripts/validate.sh` now validates JSON via
  `node -e JSON.parse` and source syntax via `node --check` over the `.mjs`; `publish.yml` no longer
  `apt-get install`s either binary. (`validate.sh` and the two `tests/*/run.sh` runners remain bash as
  dev/CI tooling — they call neither jq nor shellcheck.)

### Added

- **Root [`AGENTS.md`](AGENTS.md) + [`.github/copilot-instructions.md`](.github/copilot-instructions.md)**
  carrying the always-on rules digest. GitHub Copilot loads these natively (it does not read
  `rules/CLAUDE.md`), so SoMi's guardrail digest now reaches Copilot without the extension — closing a
  silent gap. Includes an explicit "refuse to weaken security checks" directive for Copilot, where the
  deterministic hooks don't fire and agent judgment is the only enforcement layer. (decision D3)
- **Windows-capable runtime.** The state scripts and hooks run via `node <file>` with no `bash` and no
  `jq`, so they run identically on Windows, Linux, and macOS. **Caveat (not yet closed):** the
  path-matching guards (`guard-protected-paths`, `block-secret-writes`) build forward-slash globs, and
  their behavior against native Windows `\`-separated paths is unverified — a tracked follow-up, **not**
  a claim of full guard parity on Windows. The Claude Code ↔ Copilot parity caveat is unchanged: hooks
  are a Claude Code capability and do not fire under Copilot.

> **Note for the release manager:** one item was consciously deferred — a live-wiring smoke test (a real
> per-event Claude Code session proving the manifest `command` dispatch fires the `.mjs`) was waived in
> favor of revert-as-safety-net; the residual "silent no-fire" risk should be closed by a fast-follow
> live smoke test on first real plugin load. See the work item's follow-ups.

## [1.2.0] — 2026-07-02 — trust core, deterministic loops, and the lifecycle completers

Three arcs in one minor release. **Trust core:** every load-bearing guarantee that was
documentation-only became mechanical — guardrails behaviorally tested in CI, user verification
that cannot be self-answered by an agent, briefs that cannot go silently stale. **Deterministic
loops:** the bounded loops' arithmetic (pass caps, diff caps, circuit breakers) moved from model
discipline into shipped, tested scripts with durable, resumable state and a findings ledger.
**Lifecycle completers:** nine new commands covering the problem shapes daily engineering
actually has — debugging, status/routing, PR handoff, repo onboarding, impact analysis,
dependency upgrades, release gating, and incidents. Nothing is removed or renamed; all existing
commands, agents, artifacts, and hook paths are unchanged (additive per the
[versioning policy](docs/VERSIONING.md) — hence MINOR).

### Added

- **`/atlas` — the Repo Atlas** (`commands/atlas.md` + `templates/ATLAS.md.tmpl`): one MAX-tier
  deep read of the codebase (module map, dependency rules, conventions digest, hotspots, test
  topology) written to a SHA-stamped `.somi/atlas.md`. Later MAX actions (`/design`, cold
  `/plan`, `/refactor` analysis, `/impact`) start from the atlas and deep-read **only the drift
  since its SHA** — amortizing the repo read across work items instead of paying it per feature.
  Consumers run the staleness check before trusting it; the brief's "Repo conventions in force"
  cites `atlas.md §4` instead of re-deriving. CI asserts the command's `opus` tier.
- **`/impact` — change-impact analysis** (read-only, atlas-first): blast radius with counts
  (callers per module, contracts crossed, test coverage and gaps, migration surface), the
  `/review-panel` lenses the surface warrants, and a *proceed / design-first / reconsider*
  recommendation. Runs before `/design`/`/plan` when the change's cost is the open question.
- **`/adopt` — brownfield onboarding composite** (one-time per repo): builds the Atlas, drafts
  `99-overrides.md` **pre-filled with detected conventions** (user confirms before any write —
  the batch verification protocol applied to onboarding), produces an adoption gap report (test
  thin ice, hotspots, candidate first refactors, guardrail-fit `.somi/config.json` suggestions),
  and recommends a calibration work item.
- **`/upgrade` — dependency upgrade validation**: cited changelog/breaking-change/CVE research
  (the `discovery-analyst`'s integrity rules at upgrade scope) → usage scan of the flagged
  APIs → mini-`brief.md` that doubles as the dep-gate sign-off record → human gate → migration
  under `/code-loop`. Patch/minor with nothing breaking → recommends the short path instead of
  manufacturing ceremony.
- **`/release-readiness` — the pre-release gate**: a deterministic checklist over existing
  artifacts (iterations done, open `F-<n>` Blockers/Majors via the ledger, DoD, real
  rollout/rollback, interrupted loops, `somi-check --all`) + **one** MAX fresh-context review of
  the cumulative integration diff (what per-iteration reviews structurally miss). Verdict
  (`ready` / `ready-with-conditions` with named owners / `not-ready`) + draft release notes
  generated from specs and diaries. The checklist cannot be argued green.
- **`/incident` — the sanctioned emergency lane**: minimal framing → mitigate
  (flag > revert > scoped patch; **hooks stay on**; live diary timeline) → **mandatory** debt
  capture: blameless postmortem note, a seeded `/debug`/`/plan` follow-up (an incident with no
  follow-up does not close), and a one-question guardrail retro. Exists so urgency doesn't mean
  bypassing SoMi — which is when the guardrails matter most.
- **`somi-check` — the portable working-tree guard** (`scripts/somi-check.sh`, npm `bin`): the
  working-tree subset of the hook guarantees for hosts where hooks don't run (Copilot, CI, git
  `pre-commit`): staged secret-bearing files, lockfile hand-edits (lockfile without its
  manifest; honors `lockfiles.allow_edit` / `SOMI_ALLOW_LOCKFILES`), added
  `TODO(claude)`/`FIXME(claude)` markers, scratch/backup files. Exit 1 on findings; tested in
  `tests/scripts/run.sh`; recipes in HOOKS.md/PLUGIN.md.

- **The deterministic loop core** — the bounded loops' arithmetic moves from model discipline
  into shipped, tested scripts:
  - **`scripts/somi-loop.sh`** — per-loop state at `.claude/somi-state/loop/…json`: baseline SHA
    captured once, caps resolved (flag > env > `.somi/config.json` > default), pass counting
    (exit `2` past the cap), weighted diff measurement (exit `3` over the cap; working tree
    included; **`.somi/`/`.claude/` excluded** so artifact churn no longer eats the code budget;
    out-of-scope files count double), per-pass history (verdict/counts/diff — run telemetry).
    Durable state means **loops resume after session death** (`resume`) instead of re-guessing
    baselines from a dead conversation.
  - **`scripts/somi-findings.sh` — the findings ledger** at `.somi/reviews/<slug>/findings.json`
    (committed; machine view beside the markdown reviews). Findings get stable ids (`F-<n>`), a
    stable locus (file + symbol + normalized title — never line numbers), and a lifecycle
    (`open → fixed/accepted/wontfix`). Recurrence is computed mechanically: consecutive-pass
    recurrence (exit `5`) is the `/code-loop` / `/plan-loop` circuit breaker; cross-run
    recurrence backs `/ship-loop`'s cross-layer breaker — both now work **across sessions**.
    `/review` starts by re-checking open findings; `/review-panel` records the merged set;
    `progress.md` follow-ups reference `F-<n>`.
  - `/code-loop`, `/plan-loop`, `/ship-loop` rewritten around the scripts (judgment stays with
    the model; counting doesn't), with an explicit host fallback to the old judgment-enforced
    tracking. End-to-end tests in `tests/scripts/run.sh` (cap precedence, weighted diff,
    resume, breaker semantics) run in CI. `scripts/` + `tests/` now ship in the npm package.
- **`/debug` — the debugging workflow** (`commands/debug.md` + `templates/RCA.md.tmpl`): for
  bugs whose cause is **not yet isolated** — the problem shape SoMi previously had nothing for.
  Reproduction is a non-overridable gate (failing test preferred — it stays as the regression
  guard); isolation runs a bounded hypothesis loop (default 5 — `debug.max_hypotheses` /
  `SOMI_DEBUG_MAX_HYPOTHESES`) with a **fresh-context MAX diagnosis hatch** (the `reviewer` on
  the evidence only) when narrowing stalls; the fix runs under `/code-loop` with the repro as
  acceptance; the deliverable is a one-page `rca.md` (symptom, repro, cause chain with
  `file:line`, fix rationale, blast radius, "why no test caught this"). Deliberately
  lightweight — no spec/phases ceremony; hands off to `/plan` if diagnosis reveals a
  feature-sized fix or a wrong architectural decision.
- **`/somi` — status dashboard & router** (`commands/somi.md`, read-only): bare `/somi` renders
  every work item / discovery / interrupted-resumable loop / open finding with a mechanically
  derived **next action**; `/somi <request>` classifies the problem shape and recommends the
  entry command — checking for an existing matching work item first, and never auto-invoking.
- **`/pr` — PR handoff** (`commands/pr.md`): composes the PR title + description from the work
  item's artifacts (spec/rca, verified decisions, plan-change diary entries, test evidence,
  review verdicts + open `F-<n>` findings with disposition), respects the repo's own PR
  template/house style, and runs `gh pr create` only after explicit confirmation.
- **Hook behavior test suite.** New `tests/hooks/run.sh` + fixture cases under
  `tests/hooks/cases/` (67 deny/allow cases across all four pre-tool guards), wired into
  `scripts/validate.sh` (`npm test`) and therefore CI. Each case pipes a payload into the real
  hook script under a sanitized environment and asserts the decision — a pattern edit that
  silently weakens a guarantee now fails CI. Adding a hook rule now requires a fixture
  (see `docs/HOOKS.md` §Testing hooks).
- **`.somi/config.json` — committed per-project configuration.** Loop caps
  (`code_loop.*`, `plan_loop.*`, `ship_loop.*`, `design_loop.*`, `discover_loop.*`,
  `parallel.*`) and hook policy become reviewable project policy instead of per-session env-var
  folklore. Precedence everywhere: **env var > config > default**. New hook policies:
  `dep_install.allow` (package-name **prefix** allowlist for `gate-dep-install` — scoped, unlike
  the all-or-nothing `SOMI_ALLOW_DEP_INSTALL=1`; compound commands never qualify and every
  package must match) and `lockfiles.allow_edit`. New `somi::config` helper in
  `hooks/lib/common.sh`. See `docs/USAGE.md` §Project configuration.
- **Brief supersession overlay.** `templates/BRIEF.md.tmpl` gains an append-only
  **`§10 Supersessions`** section, closing a staleness hole: the plan-change protocol updated
  spec/decisions/phases/progress but never the brief — yet the brief is the ECO tier's cached
  primary input, so a superseded decision kept being served as "in force" to every later pass.
  The protocol (in `/code`, the `coder`, and the docs) now appends a supersession line to §10
  (§1–§9 stay byte-stable for the prompt cache); brief consumers (`planner`, `coder`, `/plan`,
  `/code`) apply §10 as an overlay on §2 before trusting a decision; the `reviewer` treats a
  superseded decision with no §10 line as a **stale-brief finding**.

### Changed

- **Dangerous-bash guard hardened** (`hooks/pre-tool/block-dangerous-bash.sh`) — closes three
  bypasses found in review:
  - All checks also run against a **quote-stripped copy** of the command, so
    `bash -c "rm -rf /"` can't hide inside quoting.
  - **Force-push without an explicit target branch is denied** (`git push -f`,
    `git push -f origin`, `git push -f origin HEAD`): the current branch can't be verified and
    may be protected — naming the branch is what makes the protected-branch check meaningful.
    `+refspec` force-pushes to protected branches (`git push origin +main`, `+HEAD:main`) are
    also denied.
  - **Shell-level writes to secret-bearing paths are denied** (`> .env`, `>> …/.env`,
    `tee .env`, `sed -i … .env`, `cp`/`mv` onto a secret path) — the Bash-side twin of
    `block-secret-writes.sh`, whose `Write|Edit` matcher those shapes bypassed entirely.
    `.env.example`-style templates stay allowed.
- **Protected-paths guard normalises relative paths** (`guard-protected-paths.sh`), so a relative
  `node_modules/x.js` can't slip past the `*/node_modules/*` globs.
- **Verification protocol mechanics made explicit — the batch round-trip.** A Tasked subagent
  cannot pause mid-run to converse with the user, so "pauses inline for verification" was
  mechanically unimplementable and risked silently self-answered decisions. The
  `planner` / `designer` / `discovery-analyst` research pass now ends by returning a
  **`DECISIONS-NEEDED` block** (options with concrete pros/cons, recommendation, pre-supplied
  narrowing questions that power Discover mode); the calling command owns the user conversation
  and re-invokes the agent with a **`VERIFIED-DECISIONS` block appended** (append-only keeps the
  briefing prefix cache-warm); only then are decisions recorded `Verified with user: yes`. An
  agent never marks a decision user-verified in the same pass that generated it. Block shapes
  are canonical in `agents/planner.md`; `/plan` §5 defines the command side; `/design`,
  `/discover`, `/ship`, `/plan-loop` (a `DECISIONS-NEEDED` return pauses the loop and never
  counts toward caps or divergence), `docs/AGENTS.md`, and `rules/50-collaboration.md` updated
  to match. User-visible behavior is unchanged — you still verify every decision.

### Fixed

- Templates no longer carry plugin-relative links (`../commands/…`, `../../../skills/…`) that
  break once instantiated into a consumer repo's `.somi/` (BRIEF, PHASE, SRS, SDD, TDD,
  RD-README — now plain-text command/skill names).
- `templates/DOD.md.tmpl` referenced the pre-1.x `.somi/<slug>/` layout; paths corrected to
  `.somi/plans/<slug>/` / `.somi/reviews/<slug>/`, and the template is now referenced from the
  GOVERNANCE adoption checklist instead of being orphaned.
- `commands/plan.md` §4 pointed at the wrong section (§6) for the verification protocol.

## [1.1.1] — 2026-06-29 — CI/CD migrated to hashira v2

### Changed

- **CI/CD pipeline migrated to [`skathio/hashira`](https://github.com/skathio/hashira)'s v2
  contract.** Releases are now cut via an explicit `workflow_dispatch` with a `bump`
  (`patch`/`minor`/`major`) input, resolved by hashira's version-resolver — replacing
  `semantic-release`'s commit-message-driven inference. npm publishing uses OIDC trusted
  publishing (no `NPM_TOKEN`). CI now also runs hashira's shared `npm-package-ci.yml` (commitlint,
  CodeQL/OSV/Gitleaks/dependency-review, coverage reporting) alongside the existing
  `scripts/validate.sh` and publishability dry-run checks.
- No behavior change to any `/command`, agent, hook, or template — this release is CI/tooling only.

## [1.1.0] — 2026-06-23 — MAX/ECO economy & the execution brief

Re-tiers SoMi's models on the **SDLC-phase axis** instead of the orchestration axis. A **MAX** tier
(`opus`) front-loads the expensive reasoning — research, design, decisions, complexity mapping,
fresh-eyes review — into a dense, bounded **`brief.md`**; an **ECO** tier (`sonnet`) then executes
against that brief *without re-researching*. Previously every agent ran `opus`, spreading the
expensive model across the whole lifecycle (including the highest-volume work). Now `opus` is
concentrated where it pays off — the front-loaded brief and review — and the bulk token volume (plan
detail, iterative coding) runs on `sonnet`. This is the **plan-and-execute / model-cascade** pattern,
with **LLM-as-judge on fresh context** for review.

### Added

- **`/design` — feature/user-story design (MAX tier).** New command + `designer` agent. Settles a
  **brownfield** feature's architecture against the existing codebase — the gap between `/discover`
  (a whole new product) and `/plan` (sequencing). Reads the repo deeply, resolves the
  expensive-to-reverse calls with the user (same verification protocol as the planner), maps the
  complexity, and compiles the `brief.md`. Runs `opus` end-to-end (like `/discover`).
- **The execution brief (`templates/BRIEF.md.tmpl` → `brief.md`).** The dense, bounded MAX→ECO
  handoff every MAX action emits: decisions in force, a complexity map (`file:line`), a file map, the
  repo conventions in force, constraints/non-goals, open risks — and an explicit **"What ECO does NOT
  need to re-research"** list. References its deep docs rather than inlining them, so it doesn't bloat
  context. `/discover`, `/design`, and `/refactor` analysis all produce one; `/plan` and `/code`
  consume it.
- **`templates/DESIGN.md.tmpl`** — the feature design doc the brief references (`design.md`).
- **Repo-awareness (respect as context).** A new **SessionStart hook**
  (`hooks/session-start/detect-repo-instructions.sh`) surfaces a repo's own instruction files
  (`CLAUDE.md` root + nested, `AGENTS.md`, `.github/copilot-instructions.md`, `.cursorrules`) and any
  `.claude/agents/`. MAX actions read them once and distil the conventions into the brief, so the ECO
  tier inherits them without re-reading. Repo-local instructions **win** over SoMi defaults; SoMi
  **never auto-invokes** foreign agents.
- **MAX review loops.** `/design`, `/discover`, and `/refactor` analysis can run a bounded
  produce → review → revise loop in **MAX scope** (mirroring `/plan-loop` / `/code-loop`), and
  `/review` now accepts a `design <slug>` target — review a design + `brief.md` on a **fresh
  context**, artifacts-only, so the review isn't biased by the producer's reasoning.

### Changed (behavior — documented)

- **Default model tiers re-assigned.** `planner` and `coder` move `opus` → **`sonnet`** (ECO). All
  reviewers plus `discovery-analyst`, `designer`, and `refactorer` stay `opus` (MAX). Overridable per
  project in the agent frontmatter. **Upgrade note:** if you depend on `opus`-grade planning/coding
  with no MAX front-load, either run `/design` first (recommended — it compiles the brief the ECO
  tier needs) or set `planner`/`coder` `model: opus` in your install.
- **`/ship-loop` is now the continuous, model-switch-gated pipeline.** It optionally front-loads a MAX
  action, gates a **single** human checkpoint **at the MAX→ECO model switch** (review the brief), then
  runs `/plan-loop` → `/code-loop` to completion **under the bounded caps with no per-iteration human
  stop**. For a cold start (no MAX action), the gate falls to after `/plan-loop` — never fully
  gateless. **Upgrade note:** the old per-iteration `next` prompt is gone; the caps (per-layer +
  global budget + cross-layer breaker) are the safety net. Use `/ship` for a human gate at every
  stage.
- **`/refactor` gains an analysis mode.** Small named smells still take the surgical path; large
  refactors (multi-module, migrations, shared-shape changes) run a MAX analysis that compiles a
  refactor `brief.md`, then `/plan-loop` → `/code-loop` execute it under bounded gates.
- **`/plan` gains a depth gate.** A cold, design-heavy plan with no upstream brief now recommends
  `/design` (MAX) first rather than under-thinking the architecture on the ECO tier.
- **Loop commands document cache-prefix discipline.** Keeping `rules/CLAUDE.md` + `brief.md` + the
  spec/phase prefix byte-stable across passes lets the 5-minute prompt cache hit — a direct token
  saving in multi-pass loops.

### Notes

- No command was removed or renamed; `.somi/` artifact layout is backward-compatible (the brief and
  design files are additive). Existing plans without a `brief.md` continue to work — the planner/coder
  fall back to reading the full artifact set.

## [1.0.0] — 2026-06-21 — Rename to **SoMi** (`@skathio/somi`)

First stable release under the new name. This is a **breaking change**: the project, npm package,
and GitHub repository were all renamed from `somi-ai` to `somi`.

### Changed (BREAKING)

- **npm package** renamed `@skathio/somi-ai` → `@skathio/somi`. The old package is no longer
  updated; `@skathio/somi-ai` is deprecated and pinned at its last `0.x` release.
- **GitHub repository** renamed `skathio/somi-ai` → `skathio/somi` (old URLs redirect).
- **Plugin / Copilot-extension / marketplace identifiers** renamed `somi-ai` → `somi`.
- **Brand / display name** `SoMi AI` → `SoMi`.

### Migration

- Reinstall from the new package/marketplace: `@skathio/somi` (see the README for plugin and
  Copilot-extension install commands). No behavior or workflow changes accompany the rename — only
  the name.

## [0.4.0] — 2026-06-13 — Critical thinking, parallel review & context discipline

A quality-focused release: agents now **challenge the premise** of a request instead of taking it as
truth, reviews can run as a **parallel multi-lens panel**, provably-independent iterations can be
built in **isolated worktrees and integrated sequentially**, and the generated artifacts + ruleset
are bounded so they **don't rot the context** as a work item ages. Plus three correctness fixes in
the loop machinery and the audit hook.

> **Pre-1.0 note:** one change adjusts how the ruleset is loaded (always-on digest + read-on-demand)
> rather than "read every numbered file before acting." Behavior is preserved on the common path; the
> numbered rule files remain authoritative and are pulled in when their domain is engaged. Flagged
> here per the pre-1.0 policy (MINOR may include behavior changes, documented).

### Added

- **`/review-panel` — parallel multi-lens review.** Seats the `reviewer` plus the
  `security-reviewer` / `architecture-reviewer` / `test-strategist` lenses **as the diff warrants**,
  runs them concurrently on the *same* captured diff, then **merges and de-duplicates** their findings
  (locus-based, not line-based) into one severity-graded verdict — highest severity wins, lens
  disagreement is surfaced, not averaged. Read-only lenses; the orchestrator owns all writes. Falls
  back to sequential where the host can't spawn concurrent sub-agents.
- **`/code-parallel` — independent iterations in parallel, integrated sequentially.** Fans the
  iterations the planner marked `Parallelizable` (with **provably disjoint file sets**) into isolated
  git worktrees, builds each under `/code-loop`, then **integrates one at a time behind a gate**
  (full test run + review per merge). A merge conflict is treated as a planning bug and handed back,
  never auto-resolved. Conservative by construction: parallel only where proven, sequential
  everywhere else, with a worktree/host fallback to plain `/code-loop`.
- **Premise-challenge step** in the `planner` (step 1a) and `discovery-analyst` (step 1a). Before
  generating options, agents now state the strongest honest case *against* the request — false
  premise, XY problem, contradictory requirements, already-solved need, or cost/value mismatch — and
  pause if it doesn't hold. Discovery gains an explicit **go / no-go / pivot** decision: a cited
  "don't build this" memo is now a valid, first-class outcome instead of manufactured paperwork.
- **`Parallelizable` field** on each iteration in `templates/PHASE.md.tmpl`, recording the
  disjoint-file-set contract that `/code-parallel` verifies before fanning out.
- **Always-on rules digest** in `rules/CLAUDE.md` — the compressed, always-in-force form of the
  numbered rule files, with a documented on-demand model for loading the full files.
- **`SOMI_CODE_LOOP_REVIEW=panel`** — run the parallel review panel inside `/code-loop` instead of
  the single reviewer.

### Changed

- **`reviewer` reads a bounded artifact set.** Live decisions (not the superseded appendix), the
  active phase file(s) (not every phase), and the recent diary slice (entries since the last review,
  or the last ~10) instead of the full accumulated history — caps review cost on long-lived work
  items where `diary.md` / `decisions.md` grow without bound.
- **`planner` parallelism marking is now a precise, consumed contract.** Step 6 sets each iteration's
  `Parallelizable` field to `yes — with <N>.K` only when file sets are provably disjoint and neither
  depends on the other; `/code-parallel` is the consumer. Previously the "parallelizable" hint was a
  loose note nothing acted on.
- **Ruleset loading: always-on digest + read-on-demand.** `rules/CLAUDE.md`'s "read every numbered
  file before acting" is replaced by an always-on digest plus "read the full numbered file when you
  enter its domain" (the model the skills already use) — reducing the fixed per-agent context tax of
  re-reading ~600 lines of rules on every sub-agent invocation. The numbered files stay authoritative.
- **`rules/50-collaboration.md`** gains a "challenge the premise, not just the architecture" rule:
  deference on *direction* is correct; deference on *whether the direction is sound* is not.
- **Artifact reading-discipline & compaction.** `templates/DECISIONS.md.tmpl` (live vs. superseded
  appendix — read live, skip the archive unless tracing a supersession) and `templates/DIARY.md.tmpl`
  (recent-slice reads + optional human compaction that never drops decision/plan-change entries) now
  document how to keep artifacts from bloating every reader's context as the work ages.
- **Specialist agents name their sibling skill as the single source of truth.** `security-reviewer`
  (→ `owasp-defense`, `threat-modeling`), `test-strategist` (→ `test-strategy`),
  `architecture-reviewer` (→ `solid-principles`, `api-design`), and `refactorer` (→ `solid-principles`,
  `clean-code`) now state that on a technique divergence the **skill wins** — preventing the guidance
  drift that comes from maintaining the same knowledge in two places.
- **Honest Copilot parity docs.** README, `docs/PLUGIN.md`, and `docs/HOOKS.md` now state plainly that
  the deterministic guardrail **hooks do not fire on Copilot** and that **multi-agent orchestration
  degrades to sequential** there. Copilot is the portable subset, not a drop-in equal.

### Fixed (bugs)

- **The audit hook could create a literal `${CLAUDE_PROJECT_DIR}` directory.** When a host didn't
  expand `${CLAUDE_PROJECT_DIR}` inside `settings.json`'s `env` block, `somi::audit_log_path` returned
  the literal string and `mkdir -p` created a `${CLAUDE_PROJECT_DIR}/` directory in the repo root. The
  resolver now discards any candidate containing an unexpanded `${…}` and falls back to a
  shell-resolvable path (`hooks/lib/common.sh`).
- **`/code-loop`'s circuit breaker could miss a recurring finding.** It matched recurrences by
  `file:line + title`, but line numbers shift between passes, so the same logical finding at a moved
  line slipped past the breaker and let coder and reviewer oscillate to the pass cap. Matching is now
  `file + nearest symbol/function + title`. The same fix is applied to `/ship-loop`'s cross-layer
  breaker.
- **`/code-loop`'s diff cap was measured against an undefined baseline.** The loop now captures
  `BASELINE_SHA` once at initialization and measures the cumulative working-tree diff against it, so
  the cap means the same thing whether the coder commits each pass or leaves an uncommitted tree.

## [0.3.0] — 2026-06-02 — Discovery & requirements-engineering workflow

### Added

- **`/discover` — a new upstream discovery workflow** (the requirements-engineering and high-level
  software-design phase of the SDLC, before planning or coding). Turns a raw product idea into a
  research-grounded, traceable foundation under `.somi/rd/<slug>/` and hands it to `/plan`. Optional
  and greenfield-only; incremental work still starts at `/plan`.
- **`discovery-analyst` agent** — requirements engineer + product strategist + software architect in
  one. Performs extensive competitive and complaint research (every non-obvious claim cited; signal
  vs. noise distinguished; fabrication forbidden), then authors the document set with full
  traceability and inline user verification at every crossroads. Runs on `opus`.
- **`/discover` runs `opus` end-to-end** — the one deliberate exception to the
  `sonnet`-orchestrator / `opus`-agent split. Its output is the cornerstone of a new project, so the
  orchestration runs on the most capable model too. Documented in `docs/COMMANDS.md` / `docs/AGENTS.md`.
- **Two new skills**: `market-research` (competitor scan, complaint mining, churn analysis,
  signal-vs-noise, citation discipline, turning findings into requirements/non-goals/risks) and
  `requirements-engineering` (INVEST, MoSCoW, functional vs non-functional, acceptance criteria,
  traceability, ambiguity elimination, and which document holds what).
- **R&D document templates** under `templates/`: `RD-README.md.tmpl` (index + traceability map),
  `RESEARCH.md.tmpl`, `BRD.md.tmpl`, `SRS.md.tmpl`, `FRD.md.tmpl`, `SDD.md.tmpl`, `TDD.md.tmpl`. The
  `decisions.md` / `diary.md` for an initiative reuse the existing templates.
- **`examples/discovery-example.md`** — a worked walkthrough of a `/discover` run.

### Changed

- **`/plan` and the `planner` agent consume an R&D foundation when present.** If `.somi/rd/<slug>/`
  exists, the planner treats the SRS/FRD as the requirements source (`spec.md` cites `FR-*`/`NFR-*`
  IDs), the SDD/TDD as architectural direction (carried into `decisions.md`, re-opened only where
  planning genuinely diverges), and the research report as risk context. **Not mandatory** —
  planning still works from a bare problem statement.
- **`inject-workflow-context.sh`** now tracks `.somi/rd/**/README.md` in its state signature and
  surfaces an "active discovery" / "R&D foundation ready" hint, mirroring the existing plan hint.
- **Docs updated throughout** — `WORKFLOWS.md` (new workflow, diagram, "why discovery is separate"),
  `COMMANDS.md`, `AGENTS.md`, `SKILLS.md`, `USAGE.md`, `architecture.md`, `EXTENDING.md`, both
  READMEs, `rules/CLAUDE.md`, and `rules/50-collaboration.md` (Discovery → Planning handoff).

## [0.2.0] — 2026-06-01 — Audit-driven overhaul

### Fixed (bugs)

- **Hooks now load on a clean marketplace install.** Added `hooks/hooks.json` so Claude Code
  auto-merges the plugin's hooks using `${CLAUDE_PLUGIN_ROOT}`. The previous wiring (vendored
  `SOMI_ROOT`) only worked for hand-copy installs. The reference vendored configuration in
  `.claude/settings.json` now uses `${SOMI_VENDOR_ROOT}` to make the distinction explicit.
- **Hook output schema migrated to `hookSpecificOutput`.** `PreToolUse` denies use
  `hookSpecificOutput.permissionDecision="deny"`; `PostToolUse` and `UserPromptSubmit` context
  uses `hookSpecificOutput.additionalContext`. The old bare `{decision:"block"}` /
  `{additionalContext:…}` shapes were silently dropped by the harness — lint feedback, per-turn
  reminders, and handoff nudges were going to `/dev/null`.
- **Destructive-SQL patterns are now case-insensitive** (catches `drop database`, `truncate
  table`, etc. from lowercase tooling output).
- **`git push --force-with-lease` to protected branches is now denied**, including the refspec
  form (`origin HEAD:main`). Previously slipped through.
- **`enforce-handoff` Stop hook removed** — Stop events have no `additionalContext` channel, so
  the nudge was dead. The TODO(claude)/scratch-file detection moved to
  `inject-workflow-context` (UserPromptSubmit, which does support the channel).
- **Stale `PLAN.md` / `REVIEW.md` detection removed** — the workflow moved to `.somi/plans/<slug>/`
  long ago; the old detector never fired.

### Added

- **`gate-dep-install.sh` PreToolUse hook** — denies `npm install <pkg>`, `pip install <pkg>`,
  `cargo add`, etc. without `SOMI_ALLOW_DEP_INSTALL=1`. Adding a runtime dep crosses a trust
  boundary; the agent shouldn't drive-by it. Bare lockfile-respecting reinstalls are allowed.
- **`/code-loop`** — bounded code → review → fix loop on one iteration. Hard gates:
  `MAX_PASSES`, `SEVERITY_FLOOR`, `DIFF_CAP_LINES`, circuit breaker on recurring findings.
  Replaces `/ship`'s formerly-unbounded inner loop.
- **`/plan-loop`** — bounded plan → review → revise loop for ambiguous/architectural work. Hard
  gates: `MAX_PASSES`, divergence detector.
- **`/ship-loop`** — bounded composition of `/plan-loop` → [hard human gate] → `/code-loop` per
  iteration. The human gate between plan-done and code-start is **non-overridable**.
- **`/architecture-review`** — entry point for the `architecture-reviewer` agent (previously had
  no command entry).
- **`/test-strategy`** — entry point for the `test-strategist` agent (previously had no command
  entry).

### Changed

- **`/ship`** is now bounded by construction — Stage 2 delegates to `/code-loop`, inheriting its
  caps. Hard human gates between stages preserved.
- **`/review` absorbs `/plan-review`.** Use `/review plan <slug>` for plan-level review (or pass
  an `.somi/plans/` path). `/plan-review` command file deleted.
- **`/review` auto-invokes consultants** via Task based on a trigger table
  (security-reviewer / architecture-reviewer / test-strategist). Previously consultants were
  only mentioned in prose hints and could be silently skipped.
- **`reviewer` agent dropped Write/Edit tools.** Now read-only (Read/Grep/Glob/Bash), matching
  `security-reviewer`'s permission model. Commands own all writes to plan/review artifacts.
- **All orchestration commands run on `sonnet`** (plan/code/refactor/review/security-review,
  plus the new loop commands). Agents stay on `opus`. The opus tier no longer runs the thin
  router layer.
- **User input fenced as data** in `/plan`, `/code`, and the new loop commands; persisted under
  `context.md §1` (single source) and the work-item-started diary entry as
  ` ```user-problem-statement … ``` `. Prevents prompt injection from external problem
  statements (issues, PRs, teammate quotes) being treated as instructions by downstream agents.
- **Skills explicitly reference rules** instead of restating them. The rule is the always-on
  floor; skills add operational depth (examples, decision tables, anti-patterns) only.
- **Iteration status lives only in `progress.md`** — the `phases/<NN>.md` template no longer
  carries `Status:` fields. Single source of truth; no drift.
- **Verbatim user problem statement lives only in `context.md §1`** — `spec.md §1` is the
  agent's restatement; `diary.md` Work-item-started entry points back. No more
  three-place duplication.
- **`inject-workflow-context.sh`** now scopes the reminder block to first turn / state-change
  (signature based on `.somi/plans/**/progress.md` and `.somi/reviews/**/*.md` mtimes). Avoids
  double-loading the always-on rules content on every user turn.

### Internal

- `hooks/lib/common.sh` rewritten: `somi::deny_pretool` and `somi::context` helpers replace
  the old `somi::block` (which emitted the wrong schema for `PreToolUse`).
- `permissions.deny` in `.claude/settings.json` extended to cover `--force-with-lease`.
- Added `.claude/somi-state/` to `.gitignore` (state for the context-injection signature check).

---

## [0.1.0] — 2026-05-21 — Initial release

First public release of SoMi.

### Added

#### Workflows and commands

- Three first-class workflows: **planning** (`/plan`), **coding** (`/code`), **reviewing** (`/review`), plus the full end-to-end pipeline (`/ship`).
- Supporting commands: `/plan-review`, `/security-review`, `/refactor`.
- Human-in-the-loop gates: every stage stops for explicit user approval before proceeding.

#### Agents

- **Core**: `planner`, `coder`, `reviewer`.
- **Support**: `security-reviewer`, `architecture-reviewer`, `test-strategist`, `refactorer`.

#### Planning — user-verified decisions

- The planner pauses inline on every architectural or design decision, presenting 2–4 concrete
  options with specific pros and cons (no vague phrasings), a recommendation, and two escape
  hatches: **Other** (user proposes a custom option) and **Discover** (guided narrowing questions
  to help the user choose by asking what favors or disadvantages each option).

#### Artifact model — `.somi/` directory

Every `/plan` invocation creates a work-item directory under `.somi/plans/<slug>/` containing:

- `context.md` — background, surrounding code, dependencies, constraints.
- `spec.md` — purpose, user story, requirements, core decision one-liners, DoD.
- `decisions.md` — ADR-style log: options, pros/cons, recommendation, discovery Q&A, reversibility. Decisions are never edited in place; stale ones are superseded by new entries.
- `progress.md` — single source of truth for status; phase table; in-flight work; open decisions.
- `diary.md` — append-only chronological narrative (newest first): plan changes, blockers, discoveries, review feedback.
- `phases/<NN>-*.md` — one file per phase, with iterations, acceptance criteria, test and observability changes, rollback steps.

Reviews are stored separately under `.somi/reviews/<slug>/`, one file per `/review` run.

#### Plan-change protocol

When implementation reveals the plan needs to change, the coder: updates `spec.md`, `decisions.md` (supersede, never edit), and `phases/` in place; appends a `diary.md` entry recording what changed and why; surfaces the change to the user before continuing. The plan never shows stale state.

#### Artifact templates

`CONTEXT.md.tmpl`, `SPEC.md.tmpl`, `DECISIONS.md.tmpl`, `PHASE.md.tmpl`, `PROGRESS.md.tmpl`,
`DIARY.md.tmpl`, `SOMI-README.md.tmpl`, `REVIEW.md.tmpl`, `ADR.md.tmpl`, `DOD.md.tmpl`.

#### Ruleset and skills

- Global ruleset (`rules/`) composing: priorities, SOLID, clean code, OWASP defenses, engineering practices, collaboration norms (including the user-verification protocol).
- On-demand skills: OWASP defense, SOLID principles, clean code, test strategy, API design, observability, threat modeling.

#### Deterministic guardrail hooks

Block dangerous shell commands, block secret writes, guard protected paths, lint changed files,
audit-log every tool call.

#### Distribution

- Claude Code plugin: marketplace manifest (`.claude-plugin/`) and npm package (`@skathio/somi`).
- GitHub Copilot extension: `.copilot-extension/` manifest mirrors the Claude Code plugin.
- Validator workflow (`.github/workflows/validate.yml`): JSON, shellcheck, frontmatter checks.
- Release workflow (`.github/workflows/release.yml`).

#### Documentation and examples

Full documentation set: install, usage, workflows, agents, hooks, skills, rules, commands,
extending, versioning, governance, plugin, architecture.

Worked examples: feature plan (full six-artifact walkthrough), code review, end-to-end pipeline
transcript, and a sample consuming project showing the post-install layout.

[1.0.0]: https://github.com/skathio/somi/releases/tag/v1.0.0
[0.4.0]: https://github.com/skathio/somi/releases/tag/v0.4.0
[0.3.0]: https://github.com/skathio/somi/releases/tag/v0.3.0
[0.2.0]: https://github.com/skathio/somi/releases/tag/v0.2.0
[0.1.0]: https://github.com/skathio/somi/releases/tag/v0.1.0

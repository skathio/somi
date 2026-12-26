# Configuration

SoMi reads two config files, both optional, with the same shape:

- **Your own global file:** `~/.config/somi/config.json`, or `$XDG_CONFIG_HOME/somi/config.json` when that is set to an absolute path, or `%APPDATA%\somi\config.json` on Windows. `SOMI_GLOBAL_CONFIG` names another file, and set empty it turns the global file off.
- **The project's file:** `.somi/config.json` in the repository, usually committed.

The project's file is merged over yours: objects merge key by key, and any other value replaces. A file must be a JSON object of at most 64 KB. You rarely need to edit either by hand: ask `/somi-config` in the chat to show or change any of it.

## A project's config can only make things stricter

A project's config is cloned input, so it cannot loosen what protects you. It may tighten a quality limit, raise the quality level, add import rules, lengthen the gate's time, and put the security reviewer on high. A looser value there is ignored, and the gate says so. Nothing in it can lower what fires a review, who reviews, or what `somi pr` refuses: those are constants in the code, not configuration. `somi launch` reads only your global file, so a project cannot choose the model a session starts on.

## Tiers

SoMi has three tiers, `low`, `medium` and `high`, mapped to models for each host:

```json
{ "tiers": { "main": "medium", "claude": { "low": "haiku", "medium": "sonnet", "high": "opus" }, "copilot": { "low": "<model>", "medium": "<model>", "high": "<model>" }, "ceiling": "high" } }
```

- **`main`** is the tier your conversation runs on, medium by default. Code is written on medium, in the conversation or in `/somi-deliver`'s build, and work above the conversation's tier goes up to a worker. After `main` changes, `/somi-config` runs `somi setup`, which writes `somi-main` to your own agent folder so the conversation runs on that tier's model.
- **`claude`** has the defaults shown above.
- **`copilot`** has none, because Copilot's models vary by plan. A tier with no model runs on the session's model, and `somi doctor` says so.
- **`ceiling`** caps every tier for a session or a project. It can only lower one. Under a ceiling, the model and the effort both come from the tier it caps to.

| Role | Tier |
|---|---|
| The conversation, work you call sensitive, and fixes after a security signal | `main`, medium by default |
| Code work | medium, and one tier up when its checks fail |
| Finding files and running checks | low |
| Planning | medium |
| Design review | high |
| Security review | medium, and high when something [raises it](#the-security-reviewers-tier) |
| Code review | medium |

### An effort for each tier

A tier may be a model name, as above, or an object with a `model`, an `effort`, or both:

```json
{ "tiers": { "claude": { "high": { "model": "opus", "effort": "xhigh" }, "low": { "effort": "low" } } } }
```

An object without `model` keeps the tier's default model. With no `effort`, SoMi passes none and the host's own choice stands.

| Host | Efforts it takes |
|---|---|
| Claude Code | `low`, `medium`, `high`, `xhigh`, `max` |
| Copilot CLI | the same, and `none` and `minimal` |

Any other value is ignored, and `somi doctor` names it. Where an effort applies:

- **Workers and reviewers on Claude Code** start with their tier's effort, whatever the session passed. A reviewer's effort, like its model, comes only from your global file: a project's cannot set it.
- **Workers on Copilot** keep the session's effort outside `/somi-deliver`, because Copilot documents no option that sets it.
- **`/somi-deliver`** passes each step its tier's effort on both hosts. Its relay steps, which only run commands and report, stay at `low`.
- **The conversation** gets its tier's effort from `somi launch`, unless you pass that flag yourself, and from the start command `somi setup` prints: `--effort` on Claude Code and `--reasoning-effort` on Copilot. `somi setup` also writes it to the agent file on Claude Code, so run it again after you change the effort of the `main` tier.

`/somi-config` shows each tier's effort beside its model.

## The security reviewer's tier

When the diff shows security signals, the security reviewer runs on medium by default, and any fix stays on `main`. It runs on high when:

- you ask for a security review, such as `/somi review --security`;
- the review is asked with `sensitive` true (`somi review --sensitive`), for work you called security-sensitive: this raises the tier and adds no reviewer the diff does not call for. `/somi-deliver` passes it for work routed with `sensitive` true. Outside it nothing stores the flag: the agent passes it because `somi_route` tells it to, and the review that runs when a turn ends does not know it. If you want the high tier every time, set `review.security_tier` to `high`;
- your own file, or the project's, sets `review.security_tier` to `high`;
- it reviews again after a fix of a blocking boundary Major it found on medium.

```json
{ "review": { "security_tier": "high" } }
```

A project's config can only raise the tier, never lower it. On the benchmark, the security reviewer on medium cost 17–19% less per task than on high, and solved fewer of the small security tasks; set it to `high` if that tradeoff does not suit your project.

## Quality limits

The quality gate checks what a change touched against limits on complexity, nesting, length, parameters, copied code, import cycles, suppressions, and the size of classes and interfaces, and gives advice on file size, options objects, swallowed errors, leftover debugging and names nothing uses. 5.5.0 adds the checks [listed below](#checks-added-in-550). It runs by itself when a turn that changed code ends, and `/somi-quality` runs it on demand. The rules behind it are in [the architecture](ARCHITECTURE.md#quality-gate).

The function, file and copy limits hold JavaScript, TypeScript, Python, C# and C++ alike. A C++ parameter list counts all its parameters with a default as one.

The defaults:

| Kind | Cognitive | Nesting | Lines | Parameters |
|---|---|---|---|---|
| `function` | 15 | 4 | 60 | 5 |
| `component` (a UI component) | 15 | 4 | 150 | 4 |
| `test` | 8 | 3 | 150 | not counted |

A test's parameters are fixtures, parametrized cases or a theory's data, which no caller passes, so a test has no parameter, options or condition limit. A new function over 60 lines fails. An old function that crosses 60 lines, or grows while already over, fails only when the change added more than 40 lines to it at once (`growth.lines`); otherwise its length is advice. A config that still sets `test.params`, `test.options` or `test.conditions` loads as before, and the key is ignored.

A file may hold at most 100 in cognitive complexity, and one change may add at most 25 to a file in a commit or 100 in a pull request (`file.added_cognitive`). A copy is 100 tokens (`clones.tokens`), and a new suppression fails unless it states a reason (`suppressions.added` is 0).

Three design guardrails hold the shape of product code in JavaScript, TypeScript and Python, under `design`: a class may have at most 20 methods (`class_methods`) and 400 lines of code (`class_lines`), and an interface, object type or abstract class at most 15 members (`interface_members`). Each fires on at most 5% of what it checks in the gate's calibration projects. Only a class or interface the change creates over its limit fails. One that was there before is advice when a change takes it over the limit, or makes it bigger while it is over, and says nothing otherwise: splitting a long-standing class is a refactor of its own, not part of the change that tipped it over ([the rule audit](../benchmarks/quality/records/audit-2026-12-17.md)).

In C# a new interface over its limit fails as it does elsewhere, while the class limits are advice, because C#'s calibration projects went over 5% on them, and C++'s class limits are advice for that reason too ([record](../benchmarks/quality/records/calibration-2026-12-26-linters.md)); a new Python import loop is advice for the same reason.

### Checks added in 5.5.0

5.5.0 adds 55 checks from the 2026-12 code quality research. Each was measured on the gate's calibration projects, in [the calibration record](../benchmarks/quality/records/calibration-2026-12.md). A check **fails** a change only when it flagged at most 5% of what it checks there, counted in its own unit and in files, and of recent commits, on every corpus it applies to. Every other check is **advice**: always reported, never failing a change. Which is which is fixed in the code and is not configuration, so a project cannot turn a failing check into advice.

The [rule audit of 2026-12-17](../benchmarks/quality/records/audit-2026-12-17.md) read what each check fired on, and removed the checks that blocked good changes more often than they caught real problems. It moved five checks from failing to advice, because none of their fires was a defect: `module-state`, `query-name-writes`, and the stylesheet limits `css.ids`, `css.important` and `css.compound`, of which only `css.nesting` still fails. `!important` inside `@media (prefers-reduced-motion: ...)` is not reported at all, since the reduced-motion reset needs it. The table lists the checks the gate still runs. `hotspot` describes a file rather than a change, so it is listed only by `somi quality --scope repo`. A config that still sets a limit of a removed check, such as `change.package_files`, `change.test_ratio`, `change.test_files_added`, `names.short_name_span`, `design.type_tests`, `design.class_groups`, `design.surface_unused_percent`, `history.co_change_support`, `history.co_change_confidence_percent` or `file.functions`, loads as before, and the key is ignored.

A check with a threshold has one value per level, given as strict / standard / relaxed: strict is the calibrated value, standard is about a third looser, and relaxed is near the 99th percentile of the calibration projects. Like every limit, a project's config may only tighten it.

| Check | Languages | Fails or advises | Limit, strict / standard / relaxed |
|---|---|---|---|
| `commented-out-code` | JavaScript, TypeScript, Python, C#, C++ | fails | — |
| `unreachable-code` | JavaScript, TypeScript, Python, C++ | fails | — |
| `identical-branches` | JavaScript, TypeScript, Python, C#, C++ | advice | — |
| `identical-functions` | JavaScript, TypeScript, Python, C#, C++ | fails | — |
| `throw-literal` | JavaScript, TypeScript | fails | — |
| `broad-catch` | Python, C#, C++ | advice | — |
| `rethrow-loses-stack` | C# | fails | — |
| `lost-cause` | JavaScript, TypeScript, Python | advice | — |
| `mutable-default` | Python | fails | — |
| `unused-private-member` | JavaScript, TypeScript, Python, C# | fails | — |
| `explicit-any` | TypeScript | advice | — |
| `non-null-assertion` | TypeScript | advice | — |
| `condition-complexity` | JavaScript, TypeScript, Python, C#, C++ | advice | `function.conditions` 3 / 4 / 5 |
| `nested-ternary` | JavaScript, TypeScript, Python, C#, C++ | advice | — |
| `trivial-assertion` | JavaScript, TypeScript, Python, C# | fails | — |
| `async-void` | C# | fails | — |
| `inheritance-depth` | JavaScript, TypeScript, Python, C# | fails | `design.inheritance_depth` 5 / 7 / 7 |
| `no-test-change` | JavaScript, TypeScript, Python, C#, C++ | fails | `change.untested_lines` 300 / 400 / 400 |
| `disguised-condition` | JavaScript, TypeScript | fails | — |
| `single-item-chain` | JavaScript, TypeScript | fails | — |
| `css-duplicate-property` | CSS | fails | — |
| `css-duplicate-selector` | CSS | fails | — |
| `css-empty-block` | CSS | advice | — |
| `css-shorthand-override` | CSS | fails | — |
| `repeated-short-copy` | JavaScript, TypeScript, Python, C#, C++ | fails | `clones.short_copies` 3 / 4 / 4 |
| `trivial-comment` | JavaScript, TypeScript, Python, C# | fails | `comments.trivial_percent` 50 / 67 / 67 |
| `degenerate-override` | JavaScript, TypeScript, Python, C# | fails | — |
| `contract-changed` | JavaScript, TypeScript, Python | fails | — |
| `override-arity` | JavaScript, Python | fails | — |
| `module-state` | JavaScript, TypeScript, Python, C# | advice | — |
| `base-names-derived` | JavaScript, TypeScript, Python, C# | advice | — |
| `export-growth` | JavaScript, TypeScript, Python, C# | advice | `change.exports_added` 5 / 7 / 7 |
| `query-name-writes` | JavaScript, TypeScript, Python, C# | advice | — |
| `sleep-in-test` | JavaScript, TypeScript, Python, C# | fails | — |
| `numbered-sibling-name` | JavaScript, TypeScript, Python, C# | advice | — |
| `bare-error` | JavaScript, TypeScript, Python | fails | — |
| `hotspot` | JavaScript, TypeScript, Python, C# | the repo report only | `history.hot_percentile` 90 / 93 / 99 |
| `uncovered-added-lines` | every language, with a coverage report | advice | — |

`hotspot` reads at most the last 1,000 commits, back from the head the repo report is on; a commit or a pull request reads no history. Full history is not required: a shallow clone runs it when it holds 1,001 commits from there, or a history that ends at its first commit, as `git fetch --deepen=1001 origin <branch>` gives a CI or cloud checkout. When the window reaches a shallow boundary, the clone is partial, there is no history, or the window cannot be read, the report says in its warnings that it was skipped, with a `reason` (`shallow`, `partial`, `no-history` or `unreadable`), and it fails nothing; a stale or unreadable coverage report is `coverage-report`. `somi_quality` lists the skips as `coverage: { complete, skipped: [{ check, reason, message }] }`, `complete` true only when no check was skipped, as [Hosts](hosts.md#the-history-window) describes. `uncovered-added-lines` runs only when the project has an `lcov.info` or `coverage.xml`, and is silent otherwise. It looks for one at the project's root and in each folder above a changed file, directly or in a `coverage/` folder there, so a package of a monorepo is read from its own report.

5.5.0 also widens checks that were there before: `log-only-catch` reads a C# catch that only logs, a C# `params` parameter is counted once, a new `#pragma warning disable` or `[SuppressMessage]` in C# and a new `@SuppressWarnings` or `# pylint: skip-file` count as suppressions, `unused-import` reads JavaScript and TypeScript, `unused-binding` reads Python and C#, and the `repo` report gives the risk profile of the codebase.

Set your own under `quality` in your global file:

```json
{ "quality": { "function": { "cognitive": 15, "depth": 4, "lines": 60, "params": 5 } } }
```

Ask `/somi-config` to change one, and SoMi asks you before an agent writes a looser value. A project's `.somi/config.json` can only make a limit stricter.

### The quality level

The gate is strict by default. `quality.level` loosens it all at once, rather than limit by limit:

```json
{ "quality": { "level": "standard" } }
```

`standard` loosens each limit by about a third. `relaxed` puts the function limits near what the 99th percentile of well-kept projects' functions reach. No level allows a new suppression or loosens the rules that are not limits, such as a debugger left behind or a swallowed error. A limit you set under `quality` still applies after the level. A project's config may only make the level stricter, and the pull request text names the level when it is not strict.

### Linters

The gate also lints every file it scores, at each scope: ESLint for JavaScript and TypeScript (JSX and TSX included), Ruff for Python, clang-tidy for C++ and Roslynator for C#. A finding's rule is named `lint:<linter>/<rule>`, such as `lint:eslint/no-var`, with its file, line and message. For a commit or a pull request only findings on lines the change added are reported; `somi quality --scope repo` reports them all. An **error fails** the change and a **warning is advice**.

Each linter runs with a default config that ships with SoMi, one per language. They favour readability and anti-patterns and leave out formatting. A rule is an error there only when it flagged at most 5% of the gate's known-good projects' files and commits ([record](../benchmarks/quality/records/calibration-2026-12-26-linters.md)). By default nothing in the repository changes what is linted: no lint config, plugin, build file or compile database is read, and no comment that sets rules. A comment that switches a rule off for some lines still does, and an added one fails as a `suppression` unless it states a reason.

| Linter | Languages | Where it comes from | Licence |
|---|---|---|---|
| ESLint 10.17.0 | JavaScript, TypeScript | ships with SoMi, with typescript-eslint 8.77.0 and TypeScript 6.0.3 | MIT (TypeScript: Apache-2.0) |
| Ruff 0.17.8 | Python | ships with SoMi | MIT |
| Roslynator 5.1.0 | C# | ships with SoMi, and needs a .NET SDK, 8 or later, on your PATH | Apache-2.0 |
| clang-tidy 23.1.8 | C++ | downloaded by `somi linters install` | Apache-2.0 WITH LLVM-exception |

Where a change touches C++ and clang-tidy is not installed, or touches C# and no .NET SDK 8 or later is found, the gate adds one `lint-unavailable` warning that says how to fix it, and goes on. For clang-tidy the agent also asks whether to download it ([commands](commands.md#somi-linters)). `somi doctor` says the same, and [`somi linters`](commands.md#somi-linters) shows what can run. A linter that breaks is one `lint-failed` violation, because code that was not linted must not pass as clean.

Two settings, both in your **global** file only:

```json
{ "quality": { "lint": { "enabled": true, "project_config": ["/home/me/work"] } } }
```

- **`enabled`** is true by default. False turns linting off.
- **`project_config`** is a list of absolute folder paths, empty by default. For a repository that is one of them, or lies under one once links are resolved, the project's own lint config is merged on top of SoMi's: where both set a rule the project's value wins, and every other rule keeps SoMi's.

**Loading an ESLint config runs the repository's code**, so list only folders whose repositories you trust. See [Sandbox and trust](sandbox.md#linters). The project configs read are:

| Linter | Project config |
|---|---|
| ESLint | the flat config, `eslint.config.*` |
| Ruff | `ruff.toml`, `.ruff.toml` or `[tool.ruff]` in `pyproject.toml` |
| clang-tidy | `.clang-tidy`, with the `compile_commands.json` in the root or in `build/` |
| Roslynator | the diagnostic severities in `.editorconfig` or `.globalconfig` |

With none present, SoMi's default is used alone. A project's `.somi/config.json` cannot set `quality.lint`: it is ignored there, and the gate reports it under `ignored_config`, as it does a looser limit. A value of the wrong type, or a path in the list that is not absolute, is ignored and reported the same way, and the default or the rest of the list stands. A benchmark uses SoMi's default configs alone.

### Commit, pull request and repository scopes

The gate runs at two scopes that share every limit except how much one change may add to a file. Give either its own values under `quality.commit` or `quality.pr`:

```json
{ "quality": { "commit": { "file": { "added_cognitive": 25 } }, "pr": { "file": { "added_cognitive": 100 } } } }
```

- **`quality.pr`** applies to the whole branch since it left the main branch, which is what goes into a pull request. It is the default for `/somi-quality` and for the end-of-turn gate.
- **`quality.commit`** applies to `/somi-quality commit`, which scores what a commit adds to the last one, and to `somi check`.
- **`quality.repo`** applies to `/somi-quality repo`, a report on the whole codebase as it stands: every function and file over a limit, every copy in product code and every suppression with no reason, the most complex functions and the files with the most findings first.

### Folders that must not import others

To keep layers apart, `quality.forbid_imports` names the folders that must not import others. Each rule only adds a restriction, so both files may set them, and a new import across one fails:

```json
{ "quality": { "forbid_imports": [{ "from": "src/ui/", "to": "src/db/" }] } }
```

Each rule needs `from` and `to`, each a path prefix of at most 200 characters, and a file may hold at most 100 rules.

### How long the gate may run

The gate, its linters included, may run for 300 seconds before it counts as failed. Its time grows with the size of the change: about 900,000 changed lines of JavaScript took about three minutes on a 4-core machine. For a larger change, or a slower machine, set `quality.timeout_seconds`, a whole number from 10 to 1800, in your own file, or in the project's, which may only lengthen it:

```json
{ "quality": { "timeout_seconds": 900 } }
```

A gate that runs out of time is reported as that, and it is not a pass.

## The staged workflow on Copilot

On Copilot CLI, SoMi registers `/somi-deliver` at session start. To turn that off, set this in your global file:

```json
{ "copilot": { "workflows": false } }
```

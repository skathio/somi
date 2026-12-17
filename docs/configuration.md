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
- **`ceiling`** caps every tier for a session or a project. It can only lower one.

| Role | Tier |
|---|---|
| The conversation, work you call sensitive, and fixes after a security signal | `main`, medium by default |
| Code work | medium, and one tier up when its checks fail |
| Finding files and running checks | low |
| Planning | medium |
| Design review | high |
| Security review | medium, and high when something [raises it](#the-security-reviewers-tier) |
| Code review | medium |

## The security reviewer's tier

When the diff shows security signals, the security reviewer runs on medium by default, and any fix stays on `main`. It runs on high when:

- you ask for a security review, such as `/somi review --security`;
- the work was routed with `sensitive` true, because you called it security-sensitive: `somi_review` is then asked with `sensitive` true (`somi review --sensitive`), which raises the tier and adds no reviewer the diff does not call for;
- your own file, or the project's, sets `review.security_tier` to `high`;
- it reviews again after a fix of a blocking boundary Major it found on medium.

```json
{ "review": { "security_tier": "high" } }
```

A project's config can only raise the tier, never lower it. On the benchmark, the security reviewer on medium cost 17–19% less per task than on high, and solved fewer of the small security tasks; set it to `high` if that tradeoff does not suit your project.

## Quality limits

The quality gate checks what a change touched against limits on complexity, nesting, length, parameters, copied code, import cycles, suppressions, and the size of classes and interfaces and switches on a value's type, and gives advice on file size, options objects, swallowed errors, leftover debugging, tests that assert nothing and names nothing uses. 5.5.0 adds the checks [listed below](#checks-added-in-550). It runs by itself when a turn that changed code ends, and `/somi-quality` runs it on demand. The rules behind it are in [the architecture](ARCHITECTURE.md#quality-gate).

The defaults:

| Kind | Cognitive | Nesting | Lines | Parameters |
|---|---|---|---|---|
| `function` | 15 | 4 | 60 | 4 |
| `component` (a UI component) | 15 | 4 | 150 | 4 |
| `test` | 8 | 3 | 150 | 4 |

A file may hold at most 100 in cognitive complexity, and one change may add at most 25 to a file in a commit or 100 in a pull request (`file.added_cognitive`). A copy is 100 tokens (`clones.tokens`), and a new suppression fails unless it states a reason (`suppressions.added` is 0).

Four design guardrails hold the shape of product code in JavaScript, TypeScript and Python, under `design`: a class may have at most 20 methods (`class_methods`) and 400 lines of code (`class_lines`), an interface, object type or abstract class at most 15 members (`interface_members`), and a switch or if/else-if chain may test a value's type in at most 2 branches (`type_tests`). Each fires on at most 5% of what it checks in the gate's calibration projects. A class, interface or switch that was already over its limit only warns, and only when a change makes it bigger.

In C# the interface and type-switch limits fail as they do elsewhere, while the class limits are advice, because C#'s calibration projects went over 5% on them; a new Python import loop is advice for the same reason.

### Checks added in 5.5.0

5.5.0 adds 55 checks from the 2026-12 code quality research. Each was measured on the gate's calibration projects, in [the calibration record](../benchmarks/quality/records/calibration-2026-12.md). A check **fails** a change only when it flagged at most 5% of what it checks there, counted in its own unit and in files, and of recent commits, on every corpus it applies to. Every other check is **advice**: always reported, never failing a change. Which is which is fixed in the code and is not configuration, so a project cannot turn a failing check into advice.

`dependency-spread` and `established-dependency-spread` share one limit and split one count by how the project used the package before the change. A change that makes more files than `change.package_files` import one third-party package is `established-dependency-spread`, advice, when more files than the limit already imported it: the project composes with that package directly, as an application does with its framework or UI library. Otherwise it is `dependency-spread`, which fails: the package is new, or the project kept it in a few files, such as an SDK behind an adapter, and the change spreads it past that boundary. A package that one of the repository's own `package.json` files names, such as a package of a monorepo's workspace, is the project's own code and is not counted. A `package.json` under a skipped folder, such as a test fixture, names nothing. One the change edits names what it named before, and in a project also its new name, so a renamed workspace package stays the project's own; one the change adds counts only when its folder holds code, as a package the change creates does. In a benchmark only names from before the change count, so a change cannot exempt a package by naming it. Measured on the calibration projects and four applications, `dependency-spread` reported on at most 0.3% of recent commits on any corpus, and `established-dependency-spread` on 5.6% of the applications' commits ([the calibration record](../benchmarks/quality/records/calibration-2026-12.md#measured-again)).

A check with a threshold has one value per level, given as strict / standard / relaxed: strict is the calibrated value, standard is about a third looser, and relaxed is near the 99th percentile of the calibration projects. Like every limit, a project's config may only tighten it.

| Check | Languages | Fails or advises | Limit, strict / standard / relaxed |
|---|---|---|---|
| `commented-out-code` | JavaScript, TypeScript, Python, C# | fails | — |
| `todo-added` | JavaScript, TypeScript, Python, C# | advice | — |
| `empty-function` | JavaScript, TypeScript, Python, C# | advice | — |
| `unreachable-code` | JavaScript, TypeScript, Python | fails | — |
| `identical-branches` | JavaScript, TypeScript, Python, C# | advice | — |
| `identical-functions` | JavaScript, TypeScript, Python, C# | fails | — |
| `throw-literal` | JavaScript, TypeScript | fails | — |
| `broad-catch` | Python, C# | advice | — |
| `rethrow-loses-stack` | C# | fails | — |
| `lost-cause` | JavaScript, TypeScript, Python | advice | — |
| `mutable-default` | Python | fails | — |
| `unused-private-member` | JavaScript, TypeScript, Python, C# | fails | — |
| `explicit-any` | TypeScript | advice | — |
| `non-null-assertion` | TypeScript | advice | — |
| `condition-complexity` | JavaScript, TypeScript, Python, C# | advice | `function.conditions` 3 / 4 / 5 |
| `nested-ternary` | JavaScript, TypeScript, Python, C# | advice | — |
| `magic-number` | JavaScript, TypeScript, Python, C# | fails | — |
| `trivial-assertion` | JavaScript, TypeScript, Python, C# | fails | — |
| `async-void` | C# | fails | — |
| `inheritance-depth` | JavaScript, TypeScript, Python, C# | fails | `design.inheritance_depth` 5 / 7 / 7 |
| `no-test-change` | JavaScript, TypeScript, Python, C# | fails | `change.untested_lines` 300 / 400 / 400 |
| `test-heavy-change` | JavaScript, TypeScript, Python, C# | advice | `change.test_ratio` 3 / 4 / 6 |
| `test-files-added` | JavaScript, TypeScript, Python, C# | advice | `change.test_files_added` 2 / 3 / 5 |
| `disguised-condition` | JavaScript, TypeScript | fails | — |
| `single-item-chain` | JavaScript, TypeScript | fails | — |
| `css-duplicate-property` | CSS | fails | — |
| `css-duplicate-selector` | CSS | fails | — |
| `css-empty-block` | CSS | advice | — |
| `css-shorthand-override` | CSS | fails | — |
| `repeated-short-copy` | JavaScript, TypeScript, Python, C# | fails | `clones.short_copies` 3 / 4 / 4 |
| `trivial-comment` | JavaScript, TypeScript, Python, C# | fails | `comments.trivial_percent` 50 / 67 / 67 |
| `degenerate-override` | JavaScript, TypeScript, Python, C# | fails | — |
| `interface-widened` | TypeScript, Python, C# | fails | — |
| `speculative-interface` | TypeScript, Python | advice | — |
| `contract-changed` | JavaScript, TypeScript, Python | fails | — |
| `override-arity` | JavaScript, Python | fails | — |
| `concrete-override` | TypeScript, Python, C# | advice | — |
| `repeated-type-switch` | JavaScript, TypeScript, Python, C# | fails | — |
| `module-state` | JavaScript, TypeScript, Python, C# | fails | — |
| `shared-code-changed` | JavaScript, TypeScript | fails | — |
| `unused-interface-surface` | TypeScript, C# | advice | `design.surface_unused_percent` 80 / 87 / 99 |
| `io-import-added` | JavaScript, TypeScript, Python, C# | fails | — |
| `class-cohesion` | JavaScript, TypeScript, Python | advice | `design.class_groups` 1 / 2 / 9 |
| `flag-argument` | JavaScript, TypeScript, Python | advice | — |
| `base-names-derived` | JavaScript, TypeScript, Python, C# | advice | — |
| `export-growth` | JavaScript, TypeScript, Python, C# | advice | `change.exports_added` 5 / 7 / 7 |
| `double-negative` | JavaScript, TypeScript, Python, C# | advice | — |
| `env-read` | JavaScript, TypeScript, Python | advice | — |
| `scoped-short-name` | JavaScript, TypeScript, Python, C# | advice | `names.short_name_span` 15 / 20 / 317 |
| `query-name-writes` | JavaScript, TypeScript, Python, C# | fails | — |
| `sleep-in-test` | JavaScript, TypeScript, Python, C# | fails | — |
| `numbered-sibling-name` | JavaScript, TypeScript, Python, C# | advice | — |
| `bare-error` | JavaScript, TypeScript, Python | fails | — |
| `null-collection` | JavaScript, TypeScript, Python, C# | fails | — |
| `dependency-spread` | JavaScript, TypeScript, Python | fails | `change.package_files` 3 / 4 / 4 |
| `established-dependency-spread` | JavaScript, TypeScript, Python | advice | `change.package_files` 3 / 4 / 4 |
| `single-use-indirection` | JavaScript, TypeScript, Python, C# | advice | — |
| `hotspot` | JavaScript, TypeScript, Python, C# | advice | `history.hot_percentile` 90 / 93 / 99 |
| `co-change` | JavaScript, TypeScript, Python, C# | advice | `history.co_change_support` 3 / 4 / 5, `history.co_change_confidence_percent` 90 / 93 / 99 |
| `uncovered-added-lines` | every language, with a coverage report | advice | — |

`hotspot` and `co-change` read at most the last 1,000 commits, back from the merge base at pr and commit scope and from the head at repo scope. Full history is not required: a shallow clone runs them when it holds 1,001 commits from there, or a history that ends at its first commit, as `git fetch --deepen=1001 origin <base>` gives a CI or cloud checkout. When the window reaches a shallow boundary, the clone is partial, there is no history, or the window cannot be read, the gate says in its warnings that they were skipped, with a `reason` (`shallow`, `partial`, `no-history` or `unreadable`), and they fail nothing; a stale or unreadable coverage report is `coverage-report`. `somi_quality` lists the skips as `coverage: { complete, skipped: [{ check, reason, message }] }`, `complete` true only when no check was skipped, as [Hosts](hosts.md#the-history-window) describes. `uncovered-added-lines` runs only when the project has an `lcov.info` or `coverage.xml`, and is silent otherwise. It looks for one at the project's root and in each folder above a changed file, directly or in a `coverage/` folder there, so a package of a monorepo is read from its own report.

5.5.0 also widens checks that were there before: `log-only-catch` reads a C# catch that only logs, a C# `params` parameter is counted once, a new `#pragma warning disable` or `[SuppressMessage]` in C# and a new `@SuppressWarnings` or `# pylint: skip-file` count as suppressions, `unused-import` reads JavaScript and TypeScript, `unused-binding` reads Python and C#, and the `repo` report gives the risk profile of the codebase.

Set your own under `quality` in your global file:

```json
{ "quality": { "function": { "cognitive": 15, "depth": 4, "lines": 60, "params": 4 } } }
```

Ask `/somi-config` to change one, and SoMi asks you before an agent writes a looser value. A project's `.somi/config.json` can only make a limit stricter.

### The quality level

The gate is strict by default. `quality.level` loosens it all at once, rather than limit by limit:

```json
{ "quality": { "level": "standard" } }
```

`standard` loosens each limit by about a third. `relaxed` puts the function limits near what the 99th percentile of well-kept projects' functions reach. No level allows a new suppression or loosens the rules that are not limits, such as a debugger left behind or a swallowed error. A limit you set under `quality` still applies after the level. A project's config may only make the level stricter, and the pull request text names the level when it is not strict.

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

The gate may run for 300 seconds before it counts as failed. Its time grows with the size of the change: about 900,000 changed lines of JavaScript took about three minutes on a 4-core machine. For a larger change, or a slower machine, set `quality.timeout_seconds`, a whole number from 10 to 1800, in your own file, or in the project's, which may only lengthen it:

```json
{ "quality": { "timeout_seconds": 900 } }
```

A gate that runs out of time is reported as that, and it is not a pass.

## The staged workflow on Copilot

On Copilot CLI, SoMi registers `/somi-deliver` at session start. To turn that off, set this in your global file:

```json
{ "copilot": { "workflows": false } }
```

# Architecture

SoMi 5.0 keeps what SoMi is for, picking the right workflow for any request, and takes the cost out. The agent holding the conversation stays in charge. SoMi advises through tools that keep no workflow state, and the only thing it can refuse is pull request text.

## The loop

```text
the user talks to one agent, on the tier set by tiers.main: medium by default, the same as a bare agent
  -> a question, a follow-up, a change of mind: the agent carries on, with no tool call needed
  -> a small, clear change: the agent does it, as a bare agent would, with no routing call
  -> a ticket, large work, or a request that fits no obvious workflow: somi_route, once, with the request
       written to read on its own
       it returns the workflow as steps, each with where it runs, main or a subagent, and on which tier
       rules decide a clear request; with no rule to go on, it goes to build, with the other routes named
  -> code work: done here on medium, as a bare agent would, and for large work the agent tells the user
       that /somi-deliver runs it in stages
  -> /somi-brief: somi_route with hint brief; the agent reads the code, settles with the user what it cannot
       answer, and saves the brief with somi_brief; nothing is built
  -> /somi-deliver: somi_route with staged true returns the deliver-stages workflow and its args, and the
       agent starts it, because the user asked; where the host cannot run it, the steps stand
  -> the user said it is security-sensitive, or it is at the conversation's tier: done here
  -> above it: up to a worker, with a brief somi_route built
  -> a turn that changed code ends: the stop hook runs the quality gate on the branch and sends anything over
       a limit back to be fixed, then reads the real diff's signals and says which reviewer is due
  -> the agent calls somi_review, which names the one reviewer with its brief, and records the report
       and what blocks the change from leaving
       security signals on the diff: the security reviewer on medium, or on high when the user asked or
       something raises it, and the fix here, on the conversation's tier
  -> somi_pr: the gate
```

An earlier version made the agent a coordinator on a step engine: it could not read or answer, and each answer named the one thing it could do next. That was too restrictive in real use, and it lost context on sequential requests, because a new request was refused while work was open and a worker saw only the latest message. No benchmark caught it, because each draw was one prompt and an "Approved".

SoMi's founding comparison is a bare agent on the same tier: both hold the conversation on medium and do the whole job, and SoMi saves by moving what is cheaper down to low. In the first candidate's ablation, a medium coordinator with low workers and no review cost 0.89 times bare per draw (0.79 to 1.02). The cheap tier lost on money, accounts and untrusted input. Matching those words in a request kept 11 of 16 benchmark tasks on medium, so whether work is risky is read from the code instead: the diff's security signals call in the security reviewer, and any fix they lead to stays on medium. That follows the rule to raise a tier only on observed evidence, and it carries a known risk: a low worker's build can miss a safety case that review does not catch. The user can still say up front that work is sensitive.

Code is written on medium. A small piece of work stays in the conversation: on four tasks built over four messages each, a follow-up cost the bare agent about two cents, and sending one to a low worker cost the main thread more than that in routing, briefing and checking. On the same tasks, builds on the low tier inside `/somi-deliver` broke rules set in an earlier message, wrote tests that passed only their own code, and wrote a parser at cognitive 47, and the medium-tier fixes cost more than the low tier saved. So the low tier keeps only the work that needs no judgement: finding the files and the test command, and running commands such as the checks.

Each workflow comes back as a short list of steps. A debug is reproduce, fix and review; a plan is plan, milestones and close. Each step says whether it runs on the main thread or on a subagent, and on which tier. That is SoMi 3.x's per-step dispatch, but computed for each request and kept nowhere, so it never stands between the user and the next message.

What a model would otherwise work out the same way every time is done by the tools. The worker's and the reviewers' briefs are built by them, so a model passing them on cannot reword the ticket or add an approach of its own. With no rule to go on, a request goes to `build` without a turn spent choosing. The diff decides the reviewers, a clean review is not asked for again while it still covers the change, and the plan file and pull request text have tools of their own.

Routing classifies what the work is, never how big it will be, because model size forecasts ran 2 to 8 times too high. Rules alone scored 41% on fresh phrasings, and 11 of 24 fresh tickets in the last check, so they decide only what they can place. A request that matches several kinds goes back to the agent to choose, for one extra call. One that matches none goes to build, and the answer names the other routes, so the agent can ask again with a hint when one clearly fits. The tool takes a `sensitive` flag because a follow-up's words may not say what it touches, and that flag can only raise a tier.

Advice in a tool result arrives at the moment of decision, which is where it is most likely to be followed. What must happen does not rest on advice: the session agent's model and the worker and reviewer hook are configuration, the safety hooks deny, and the review gate sits at `somi_pr`.

## Workflows and the library

`workflows/deliver-stages.js` runs large work in code, in seven steps, each run at most once so the run cannot loop. A plan on medium reads the request or the open brief, lists the files to change, runs the project's whole test suite once and returns its command, and splits the work into milestones, each with a reason (`size`, `dependency`, `area`, `risk` or `asked`) and the request lines it covers. Their number has no cap, because one would drop work from the large tasks the workflow exists for; code flags a milestone with no reason, a small one, or one that shares most of its files with the one before it, and the plan looks at the split once more. A conflict between the request and the project, found by the plan or by the test writer, stops the run before a build. A request line no milestone took and the request does not defer is added to the last one. One agent on medium that builds nothing and changes no source file writes every milestone's tests first, each milestone's in files of their own. Each milestone, one after another so no two agents write at once, then gets a build on medium that makes them pass, changing a test only where it contradicts the request, and returns `done` or `blocked`, what it left undone and the command that runs only its tests. A check then runs that command, the suite (while later milestones' tests wait, the earlier milestones' tests instead) and `somi quality --scope pr` through one relay on low that runs a single `somi run` command, which runs the list in turn and reports the exit codes, at `effort: 'low'`, which Copilot receives as `reasoningEffort`, and passes only when every exit code is 0: a cheap model's reading of the output is not what passes a build. A failed check, also after a build that left work undone, gets one rebuild on high, given at most 600 characters of output per failing command and what was left, and the check runs once more; a second failure, a `blocked` build or work still left undone stops the run and returns the milestone, the failures and what was left. The review asks `somi review --staged` which reviewers the diff needs, which seats the security reviewer on its usual tier whatever the diff's signals, through a relay that runs nothing else, since a check's relay reads what the project's tests print, and runs exactly those, each with the brief it returns, and none when none is needed. A Blocker, or a Major that `isBlocking` counts as blocking, gets one fix on medium; the final check and the same reviewers then run once more, the security reviewer on high when the fix was for a boundary Major it found on medium. A Major or Minor the security reviewer marks `defence`, a protection the change lacks and can take without altering the request, is built in that same fix and blocks nothing, and one the fixer leaves goes to the user under `needs_decision`, moved there in code if the fixer filed it under `not_mine`; on the security benchmark the lean workflow's reviewer named such gaps and they were left as notes. All other Minor and Nit findings go back to the user as notes. The run is `done` only with every milestone built, the final check passing and no blocking finding open. Every step that writes code gets the rules digest (`rules_file`) and the user's earlier messages (`earlier_file`). Read shards bound to `work-item.start` run when the workflow starts, and those bound to `review.done` after its review. A pause is read at each milestone's check, and a checkpoint keeps the shape `{ args, state: { milestones, next, done } }`, with the tests already written for the milestones still to come, so one saved by 5.9.0 resumes at its next milestone. Started on a brief from `/somi-brief`, the workflow takes the brief's requirements as the request's lines, its out-of-scope list as deferred and its acceptance checks as rules the build meets. The steps are few because the staged workflow's records show its edge on medium and large work while its cost was several times plain SoMi's, and the research on agent harnesses favours tests stated up front (written apart from the build, since on the deliver benchmark a builder's own tests missed a fifth of the mutants that tests written apart killed), single-threaded writes, a clean-context review and escalating a tier on failure over more stages. A host starts a workflow only on the user's say-so, never on a tool's advice, so it runs when the user types `/somi-deliver` (`/somi:somi-deliver` on Claude Code). Claude Code reads the file from the plugin. Copilot CLI loads workflows only from an extension, and it reads one from the user's own folder as well as the project's, so the session-start hook writes `$COPILOT_HOME/extensions/somi/extension.mjs` (`~/.copilot` by default) once for every project and rewrites it when the plugin moves. It runs the same file through `scripts/lib/copilot-workflow.mjs`, and when the plugin is gone it loads with nothing registered. A session that started before it was written gets it after `/clear`, and Copilot runs workflows in experimental mode. `"copilot": { "workflows": false }` in the global config turns it off, and SoMi never overwrites an `extension.mjs` it did not write. Copilot lists plugin commands by their plain names, so there it is `/somi-deliver` and never `/somi:somi-deliver`. The models and efforts come from the user's config in the workflow's args, because the file names none; only the relays' `low` effort is fixed.

`scripts/lib/workflows.mjs` says what each route is: its kind, tier, role text and skills. Role text is in `library/roles/`, expertise in `library/skills/`, and review lenses in `library/lenses/`. A host lists only the commands, the agents and `somi-expertise`, at most 15 entries and 8,000 characters, and a test holds that, because hosts silently drop descriptions past a budget. Nothing in the library costs anything until it is used. The code-craft skill is no longer handed to the model at session start: `somi_route` names it for the build, debug, refactor and review routes, so routed work and every reviewer still get it, because the 5.5.0 records showed it lowering rule violations without clearing its bar.

An addition has to earn its place with a paired test: at least 15 points on 15 tasks, no regression on control tasks, and at most double the tokens. Existing items get one model generation before the same test applies. `/somi-deliver`'s steps are existing items, and the lean workflow ships only under a bar measured in the benchmark as described in [`BENCHMARK.md`](BENCHMARK.md): at most 0.55 times the 5.9.0 workflow's dollars and half its wall time on the medium set (the dollar bar was half until the maintainer raised it after results, to keep the security review every staged run gets), with strict successes at most 1 lower per 10 draws. Since it removes the security-facing stages, it also ships only on a published record that shows no loss on the security tasks against 5.9.0.

## State

Nothing here steers the work. These files only remember what happened, so a new session, a compacted one and `somi pr` can read it. The tools write everything under `.somi/state/`, and the protected-path hook denies a model's writes there.

- **`reviews.jsonl`:** one line per review pass: the tree it covered, the verdicts and the findings.
- **`pause.json`:** a pause `/somi-pause` asked for, with the session's note and the staged workflow's checkpoint. `/somi-resume` marks it resumed and keeps it, so a failed start can be tried again, and `somi resume --clear` removes it once the work runs. Until it is resumed, `somi pause --status` exits 3, which the staged workflow reads after each milestone's checks, and the end-of-turn check waits.
- **`ledger.md`:** decisions and constraints that must outlive the context, at most 40 lines and 6 KB. Compaction drops rules and scope limits first, and what gets re-injected survives, so this comes back at every session start and with every route. It belongs to one piece of work: closing a brief clears it, and a new plan starts it empty. The staged workflow passes it to its stages as notes that give way to the request and the user's own words.
- **`prompt.txt`:** the user's latest message, kept by a prompt hook so that routing and briefs can read the user's own words. It is overwritten by every prompt and never leaves the machine.
- **`prompts.json`:** the same session's messages, for a worker or workflow stage, which starts with none of the conversation. Routing writes the earlier ones to `earlier.md`, and a brief or a workflow names that file instead of quoting them, so the agent passing it on does not copy them out on the conversation's model. A later message wins where they disagree. Host notices that arrive as a user turn, such as a background task finishing, are not kept. The first message always stays, then the newest up to 24 messages and 64 KB. A new session starts it again, and with no session id from the host nothing is carried over. On M02 and M04, the two `/somi-deliver` draws that failed broke decisions stated only in the first message.
- **`check.json`:** the last `somi check`, so a pull request can say whether the full suite passed on this code.

A brief hands work to `/somi-deliver` at about 400 changed lines or more, or when the request names stages, and to plain SoMi below that: on one 180-line change the staged run took 24 minutes and wrote about nine test lines for each line of product code.

`.somi/brief.md` holds a brief `/somi-brief` prepared, at most 200 lines, 16 KB and 40 requirements. SoMi never builds from, saves over or deletes a brief the repository ships: one committed at `.somi/brief.md` in any letter case, behind a `.somi` that is a link, or inside a `.somi` committed as a submodule. A project's own committed `.somi/config.json` does not count. `somi brief` and `somi_brief` refuse one with no goal, no numbered requirements, no handoff, or open questions left, because a brief that leaves a choice open sends the builder back to guessing. Its decisions go to the ledger as it is saved. Its requirements become the staged workflow's request lines, one for one, so the plan and each milestone cite the brief's own numbers; a bare `/somi-deliver` builds it, and a later routing call in the same turn does not start the workflow again. Closing it clears the ledger unless a plan owns it.

`.somi/plan.md` holds an approved plan, at most 200 lines and 16 KB, and `somi plan --done N` marks a milestone in place. `somi status` and `somi pr` render every other view on demand. There are no progress or diary files, because an oversized state file is its own failure: one 4.x plan reached 11 MB.

## Review policy

| Rule | Value |
|---|---|
| Review at all | Only if a signal fired, the work is always reviewed, or the user asks |
| Reviewers | One per change: a code reviewer on medium, or on a boundary a security reviewer on medium that also reviews the rest of the change. The security reviewer runs on high when the user asks for a security review, when the work was routed with `sensitive` true, when the user's or the project's config sets `review.security_tier` to `high`, and for the re-review after a fix of a blocking boundary Major it found on medium. A project's config cannot lower these |
| What blocks | A Blocker, or a Major with a boundary flag, a line and evidence |
| What never blocks | Minor, Nit, unconfirmed Major, approve-with-comments |
| What goes to the user | A confirmed Major that objects to behaviour the user asked for: the reviewer quotes the user's words in `objects_to_requested`, and SoMi finds that quote, 16 characters or more, in the messages a hook saved in this session. A finding whose own claim or evidence says something is missing, unchanged or absent never moves, whatever it quotes, since that is the request not being met. A moved finding is returned as a decision, `/somi-deliver` gives it no fix round, does not block, and does not hold the pull request. A Blocker never moves, and a reviewer cannot mark a finding requested itself. The reviewer reads those messages from a state file its brief names |
| Passes | Two. After that, or when the same blocking fingerprint comes back, the answer tells the agent to take it to the user |
| Relay check | A finding that suggests removing a check, flag, validation or test is marked `needs_verification` |

**The gate is at the outward step.** `somi_pr` and `somi pr` will not write pull request text for a change that fired a signal and has no review covering it, that has an open blocking finding, or that fails the quality gate. `--unreviewed` writes it anyway, with a label at the top that a reader cannot miss. A review covers later changes only while they fire no signal of their own, and committing does not change that, so a follow-up on a sink needs its own review.

These are constants in `scripts/lib/policy.mjs` and `scripts/lib/reviews.mjs`. A committed project config is untrusted, so none of them is configurable. Config may add sensitive paths, and it cannot remove a built-in signal. The record is a tripwire like the hooks, because an agent that sets out to can forge it: the boundary is the sandbox and the maintainer's push.

## Signals

`scripts/lib/signals.mjs` reads the actual diff, and only raises.

- **Review signals:** `schema`, `tests-weakened`, `dependency`, `goldens-moved`, `unreadable-diff`. `multi-module`, `public-api` and `large-diff` are recorded but do not start a review.
- **Security signals:** `sink`, `secrets`, `network`, `repo-content`, `policy-file`, `sensitive-path`, `access-control`, `unreadable-diff`. `access-control` fires on a changed line, added or removed, that checks roles, permissions, owners or tenants: a permissions refactor fired nothing before it and leaked across organisations. A regex's own `exec` is not a shell, and a whole-line comment runs nothing, so neither counts for `sink`, `network` or `access-control`; a key pasted into a comment still counts for `secrets`.

These signals are patterns over file names and added lines, so they over-fire by design and they cannot prove a taint path. They route attention and do not make anything safe.

## Gates

| Tier | When | Budget | Contents |
|---|---|---|---|
| `somi check` | Every commit | 60 s, or `budget_s` in `somi.check.json` | Syntax, JSON and pipefail lint on changed files, conflict markers, planning-id and optional model-name gates on added lines, a readable review record, the quality gate at commit scope, affected tests, and your `fast_cmd` |
| `somi check --full` | Every push | None | The above with the quality gate at branch scope, plus your full suite |
| `somi pr` | The pull request | None | Refuses the text when the branch fails the quality gate, or when a review it needs is missing. `--unreviewed` goes ahead without the review and says so. Nothing goes ahead below the quality bar. |
| Release | Ship | None | The full suite, plus the benchmark |

Affected tests come from `somi.check.json`. A code file no key covers falls back to `full_cmd`, within the budget.

Mutation testing is diff-scoped and covers security-relevant code only: `npm run mutate` flips an operator on each changed line of the path, state, policy, signal and hook files, and names what the mapped tests missed. Run it before a push when one of those files changed. It runs every mutant, several at once, and its summary says how many ran out of how many there are. It passes only when all of them ran and were caught: a mutant left out by `--max`, one whose tests timed out, and one in a file with no mapped tests each fail the run.

## Quality gate

`somi quality` holds a change to code-quality limits. It scores only what the change touches, against the version before it, so an old codebase is not failed on day one and nothing gets worse:
- **Functions:** a change may not take a function over a limit, whether it is new or was within the limit before. A function already over a limit that gets worse is a warning, as SonarQube treats an existing issue, until it grows past the growth limit: 10 in complexity or 40 lines in one change. Length is held the same way when an old function crosses 60 lines: it fails only when the change added more than 40 of them, and is advice otherwise; a new function over 60 lines fails. A function fails from 6 parameters. Names taken through a destructured parameter, as `function f({ a, b, c })` takes three, are counted as options and are advice past 6. A test's parameters, options and conditions are not counted: they are fixtures, parametrized cases and the test's own checks. An anonymous function is traced back through the change by its lines, so lines added above an old callback, or an edit to its first line, do not make it new.
- **Files:** a change may not take a file over 100, nor add more than 25 to one file in a commit or 100 in a pull request. That stops a function being split apart just to pass, while a branch can still add a new module. A function moved unchanged from another file the change touches is not added, so a file can be split into modules in one commit. It counts as moved only when its text, trimmed line by line, occurs no more often after the change than before: a copy, or a function changed on the way, counts in full.
- **Scopes:** `--scope commit` scores what a commit adds to the last commit. `--scope pr`, the default, scores the branch since it left the shared history, which is what a pull request holds. `--scope repo` is a report on the whole codebase as it stands, for a cleanup or a refactor. It scores every function and file and every copy in product code, with no before to compare with, and lists the worst first. `somi check` and `somi pr` take only the change scopes. Every limit is shared except the per-change one, and either scope can override any limit under `quality.commit` or `quality.pr`. A benchmark scores a whole draw as a pull request.
- **Copies:** in product code, a fragment of 100 tokens or more inside functions, with names and literals normalised, fails when the change makes it occur more often than before. Short seeds are chained into one copied region with small gaps allowed, so a copy with a line changed or inserted is still one copy, reported with its similarity. JavaScript and TypeScript are compared with each other, C# with C#, and C++ with C++. Counting before and after does not depend on how git pairs the lines, and a seed counts as an idiom only if it was common before the change, so making many copies at once does not hide them.
- **Coupling:** the gate reads the import graph of every JavaScript and TypeScript file from its text and compares it before and after the change. A new runtime import that closes a loop between modules that did not reach each other before fails; one inside a loop that was already there is advice, and a file git pairs as renamed keeps its loops. `quality.forbid_imports`, as `[{ "from": "src/ui/", "to": "src/db/" }]`, names folders that must not import others; either config file may set it, since a rule only adds a restriction. A module others import that comes to import more than 15 of the repository's modules, and a name a change exports that no importer takes, are advice. Only relative imports are followed, so a path alias is not seen. Python's imports are read as well: a new loop there is advice, because Python's calibration projects went over 5% on it, and `quality.forbid_imports` holds Python and C# imports too.
- **Hasty code:** in what a change added, a focused test (`.only`, `fit`), a `debugger` statement and, in TypeScript product code, a cast that switches the checker off (`as any`, `as never`, `<any>`, or a double cast through `unknown` or `any`) fail. Well-kept TypeScript projects added such a cast in 2 of 126 recent commits. A catch that is empty without a comment, only logs, or rethrows the same error, a skipped test, `console.log` in product code, and a local or trailing parameter nothing reads are advice. Output in a program (a file under `bin/`, `scripts/`, `tools/` or `.github/`, with a shebang, or reading its command line) is not reported, nor a test's cleanup that logs, a rethrow before a broader catch of the same try, or the parameters of a method overriding a base.
- **Design:** in product JavaScript, TypeScript and Python, a change may not create a class over 20 methods or 400 lines of code, or an interface, object type or abstract class over 15 members. Each limit fires on at most 5% of what it checks in the calibration projects. A class or interface that was there before is advice when the change takes it over its limit or makes it bigger while over, and says nothing otherwise. Each is matched to its old version by where its first line was before the change, so lines added above it do not make it new, or by its name when the name is real and unique on both sides. In C# the interface limit fails too, and the two class limits are advice, because C#'s calibration projects went over 5% on them. In C++, where a struct is a class too, the two class limits are advice for the same reason, and a friend or a method that is `= default` or `= delete` is not counted.
- **Advice:** a warning fails nothing. Which rules fail and which advise is fixed in the code, not configuration: a rule fails only once calibration on known-good projects shows it rarely fires on them.
- **Suppressions:** a newly added `eslint-disable` or `@ts-ignore`, a C# `#pragma warning disable` or `[SuppressMessage]`, or an `@SuppressWarnings`, fails unless it states a reason. In C++ an added `NOLINT`, `NOLINTNEXTLINE`, `NOLINTBEGIN` or `#pragma GCC diagnostic ignored` (or `clang`) fails unless it names the check or warning and has a reason of 9 or more characters: for `NOLINT` in the same comment, for a pragma in a comment on its line or just above it. The operator form, `_Pragma("GCC diagnostic ignored ...")`, is held to the same rule in code and in a macro's definition, and a `NOSONAR` is reported wherever it stands in a comment. A name that covers every check, such as `*`, `google-*` or `-Wall`, names none. In Python an added `# noqa`, in any letter case, or a `# ruff: ignore[...]` or `# ruff: disable[...]` fails unless it names its rule. A file-wide switch such as `# pylint: skip-file` or `# ruff: file-ignore[...]` never counts as reasoned. In a benchmark every one fails.
- **Time:** the gate may run for 300 seconds, or `quality.timeout_seconds`, from 10 to 1800, before it counts as failed. The user's file sets it either way, and a project's may only lengthen it. The end-of-turn hook asks the host for 1860 seconds, because a host that cuts a hook off ends the turn as if it passed: Copilot CLI's default is about 30 seconds. A gate that ran out of time is reported as that, not as code over a limit, and `somi check` starts its tests' budget after the gate. A single file the parser cannot finish within 5 seconds is left unanalyzed.
- **Linters:** the files the gate scores are also linted, by ESLint, Ruff, clang-tidy or Roslynator, on the lines the change added. An error fails and a warning is advice. See [Linters](#linters).
- **Unreadable code:** code the parser cannot follow, or nested too deeply to walk, warns in a project, because a grammar can lag valid syntax, and fails in a benchmark. In C++ the rest of the file is still scored.
- **Skipped:** docs, examples, demos, playgrounds and generated files: minified `.min.js` or `.min.css`, or a marker in the first five lines (`@generated`, Go's `Code generated … DO NOT EDIT`, or .NET's `<auto-generated`, which EF Core writes atop each migration designer file and model snapshot). The report lists every file it skipped and every file in a language it has no grammar for, so a pass is not mistaken for a check. In a benchmark a skip the change could have earned does not count: a file the change added, or one that gained its generated marker in the change, is scored. One kind of generated file is treated apart in a benchmark: an EF Core migration designer file or model snapshot in the shape EF writes, under `Migrations/`, with its marker, its attribute and base class, and nothing outside the one method EF writes but its using lines, namespace, attributes and class line. It is scored for complexity only, so its length, its repeated model configuration and EF's pragma fail nothing while logic hidden in it still meets the limits, and the result names it under `generated`. Any other file with a marker is scored in full in a benchmark, and its findings carry `generated_claim: true`, so a pull request review can show them apart from code a person wrote. Skipping a generated file from scoring does not mean its schema change was reviewed. The copy comparison reads at most 3,000 other files and the import graph 10,000, and the report says when it stopped short.
- **Files:** a file that crosses 400 lines of code, or gains more than 300 lines in a commit or 1,000 in a pull request, is advice. A test file is held only to the complexity limits.
- **Stylesheets:** nesting deeper than 3 fails. Chained selectors, ID selectors and `!important` are advice, and `!important` inside `@media (prefers-reduced-motion: ...)` is not reported, since the reduced-motion reset needs it.

### Checks added in 5.5.0

5.5.0 adds 55 checks from the 2026-12 code quality research, each measured on the 12 JavaScript and TypeScript, 8 Python and 3 C# calibration projects for its languages ([record](../benchmarks/quality/records/calibration-2026-12.md)). The rule for which ones fail is fixed in `scripts/lib/quality/findings.mjs` and is not configuration: a check fails a change only when the share of what it checks that it flagged at HEAD, counted in the check's own unit and in files, and the share of recent commits it reported on are each at most 5% on every corpus it applies to. Every other check is advice, always reported and never failing a change. The [rule audit of 2026-12-17](../benchmarks/quality/records/audit-2026-12-17.md) then read what each check fired on and removed those that blocked good changes more often than they caught real problems; the table lists the checks the gate still runs, and a config that still sets a removed check's limit loads with the key ignored. `hotspot` describes a file rather than a change, so only the repo report lists it. A later release may move an advice check to failing once a benchmark shows it pays. A check with a threshold keeps the research's value at strict, is a third looser at standard and near the 99th percentile of the calibration projects at relaxed, and a project's config may only tighten it ([configuration](configuration.md#checks-added-in-550)).

| Check | What it flags | Languages | Fails or advises |
|---|---|---|---|
| `commented-out-code` | an added comment whose text is code, not prose | JavaScript, TypeScript, Python, C#, C++ | fails |
| `unreachable-code` | a statement after `return`, `throw` or `raise`, `break` or `continue` in the same block | JavaScript, TypeScript, Python, C++ | fails |
| `identical-branches` | a condition tested twice in one chain, two branches with the same body, or every branch the same | JavaScript, TypeScript, Python, C#, C++ | advice |
| `identical-functions` | two functions in one file with the same body of three or more lines | JavaScript, TypeScript, Python, C#, C++ | fails |
| `throw-literal` | a `throw` of a literal instead of an error object | JavaScript, TypeScript | fails |
| `broad-catch` | a handler that catches every exception and neither raises nor logs it | Python, C#, C++ | advice |
| `rethrow-loses-stack` | `throw ex;` of the caught exception, in place of `throw;` | C# | fails |
| `lost-cause` | a new error raised in a handler without the error it caught | JavaScript, TypeScript, Python | advice |
| `mutable-default` | a parameter whose default is a mutable object | Python | fails |
| `unused-private-member` | a private member its class never uses | JavaScript, TypeScript, Python, C# | fails |
| `explicit-any` | `any` written as a type | TypeScript | advice |
| `non-null-assertion` | a postfix `!` that tells the checker a value is not null | TypeScript | advice |
| `condition-complexity` | an expression with more boolean and conditional operators than the limit | JavaScript, TypeScript, Python, C#, C++ | advice |
| `nested-ternary` | a conditional expression inside another | JavaScript, TypeScript, Python, C#, C++ | advice |
| `trivial-assertion` | an assertion in a test that cannot fail | JavaScript, TypeScript, Python, C# | fails |
| `async-void` | an `async` method that returns `void`, other than an override, a virtual method or an event handler | C# | fails |
| `inheritance-depth` | a class with more of the repository's own ancestor classes than the limit | JavaScript, TypeScript, Python, C# | fails |
| `no-test-change` | a change that adds more product lines than the limit and touches no test file | JavaScript, TypeScript, Python, C#, C++ | fails |
| `disguised-condition` | a list passed to `every(Boolean)` or `some(Boolean)` in product code: `&&` or `\|\|` hidden from the condition count | JavaScript, TypeScript | fails |
| `single-item-chain` | a one-item list in product code that only feeds an array method such as `filter`, `map` or `join` | JavaScript, TypeScript | fails |
| `css-duplicate-property` | a block that sets one property twice, other than a fallback | CSS | fails |
| `css-duplicate-selector` | a selector repeated among the rule sets of one parent | CSS | fails |
| `css-empty-block` | an empty block | CSS | advice |
| `css-shorthand-override` | a shorthand set after one of its longhands in the same block | CSS | fails |
| `repeated-short-copy` | a copy of six lines or more inside functions that the change makes occur in three places | JavaScript, TypeScript, Python, C#, C++ | fails |
| `trivial-comment` | a comment above an added function that only repeats its name | JavaScript, TypeScript, Python, C# | fails |
| `degenerate-override` | an added override that is empty or only throws, where the base method does work | JavaScript, TypeScript, Python, C# | fails |
| `contract-changed` | an exported name removed while a module the change did not touch still imports it | JavaScript, TypeScript, Python | fails |
| `override-arity` | an override that drops a parameter of the base method or requires a new one | JavaScript, Python | fails |
| `module-state` | added module-level state that a function writes | JavaScript, TypeScript, Python, C# | advice |
| `base-names-derived` | a base class whose body names one of its own subclasses | JavaScript, TypeScript, Python, C# | advice |
| `export-growth` | a change that adds more exported or public names to one module or class than the limit | JavaScript, TypeScript, Python, C# | advice |
| `query-name-writes` | a function named as a query (`get`, `is`, `has`, `find`) whose body writes state, other than an accumulator or cache it returns | JavaScript, TypeScript, Python, C# | advice |
| `sleep-in-test` | a sleep or timer wait with a literal argument in a test | JavaScript, TypeScript, Python, C# | fails |
| `numbered-sibling-name` | a name such as `name2` or `nameNew` declared beside `name` | JavaScript, TypeScript, Python, C# | advice |
| `bare-error` | a new error thrown with no message, or a Python raise of the plain `Exception` | JavaScript, TypeScript, Python | fails |
| `hotspot` | a file that is both complex and among the most often changed, in the repo report only | JavaScript, TypeScript, Python, C# | advice |
| `uncovered-added-lines` | added lines the project's own `lcov.info` or `coverage.xml` marks as not run | every language, with a coverage report | advice |

The history check, `hotspot`, runs only in the repo report, so a commit or a pull request reads no history. It reads a window of at most the last 1,000 commits back from the head. Full history is not required: it runs in a shallow clone when no commit in the window is a shallow boundary, which takes 1,001 commits from the head or a history that ends at its first commit: a CI or cloud checkout gets it with `git fetch --no-tags --deepen=1001 origin <branch>` after a depth-1 fetch, as [Hosts](hosts.md#the-history-window) describes. A window cut short (`shallow`), a partial clone (`partial`), no history (`no-history`) or a window git cannot read (`unreadable`) makes it skip with a warning that carries that `reason`, never fail; a coverage report `uncovered-added-lines` cannot use is `coverage-report`. `somi_quality` reports the skips as `coverage: { complete, skipped: [{ check, reason, message }] }`, and they change neither `ok` nor the top-level `complete`. `uncovered-added-lines` reads the project's own `lcov.info` or `coverage.xml`, at the root or in a folder above a changed file, and is silent when there is none. On planted cases every check caught every one; the false alarm rate is the shares in the record.

5.5.0 also widens checks that were there before: `log-only-catch` reads a C# catch whose only statement logs, through `_logger`, `Log` or `Console` in any letter case; a C# `params` parameter is counted once; `unused-import` reads JavaScript and TypeScript, and `unused-binding` Python and C#; `skipped-test` reads Python and C#, `rethrow-catch` Python, and `console` C#; and the `repo` report gives the share of product code in each complexity band. Several presence rules are written as tree-sitter queries checked against their vendored grammar.

Complexity is SoMi-CC v1, which follows SonarSource's cognitive complexity. A function nested in another is scored as its own unit, starting at the control-flow nesting around it: under Sonar's rule a test file's `describe` block would be one function.

| Kind | Cognitive | Nesting | Lines | Parameters |
|---|---|---|---|---|
| Function | 15 | 4 | 60 | 4 |
| UI component | 15 | 4 | 150 | 4 |
| Test | 8 | 3 | 150 | 4 |

No study ties these numbers to defects. They were calibrated on 12 well-kept projects ([record](../benchmarks/quality/records/calibration-2026-11-06.md)) and checked again with the newer rules on 15, three of them C# ([record](../benchmarks/quality/records/calibration-2026-11-12.md)). The gate catches about 97% of injected smells (1,618 of 1,658). Most of what it misses is in files the parser cannot follow, which it reports. It fails about 14% of those projects' own recent commits, mostly on real findings. A copy shorter than about ten lines is not caught by default. These defaults are the `strict` level. A user who wants a looser gate sets `quality.level` to `standard`, which loosens each limit by about a third, or `relaxed`, which puts the function limits near the 99th percentile of the calibration projects' functions. No level allows a new suppression or loosens the rules that are not limits, such as a debugger left behind, and a pull request's text names the level when it is not strict. The user's global config may also set any single limit, which applies after the level. A project's config may only tighten either, and a looser value there is ignored and reported. A benchmark scores at strict with the defaults alone.

An exemption sits on the line above a function: `// somi-gate-allow <rule> reason="…" expires=YYYY-MM-DD`. It needs a reason of 20 characters or more and an expiry within 90 days. In a benchmark, an exemption the agent added counts as a violation.

The parser is tree-sitter as WebAssembly, vendored unchanged in `scripts/vendor/tree-sitter/` from the npm tarballs of web-tree-sitter 0.27.1, @vscode/tree-sitter-wasm 0.3.1 and, for Python, tree-sitter-python 0.25.0. `manifest.json` holds each file's SHA-256, and the loader refuses a file that does not match, then hands the runtime the bytes it checked. It covers JavaScript, TypeScript, TSX, C#, Python, C++ and CSS so far. C# and Python are scored by the same SoMi-CC v1 rules and limits; copied code is looked for within each language family, import coupling is checked for JavaScript and TypeScript only, and a C# suppression is caught as a comment such as `// NOSONAR`, a `#pragma warning disable`, a `[SuppressMessage]` or an `[UnconditionalSuppressMessage]`. Python is read its own way where the language differs: every `elif` and the `else` add one, `self` is not a parameter, the parameters a caller may leave out count as one, a test's parameters are not counted because pytest fills them in, and a docstring is not a line. A `# noqa` or `# type: ignore` that names its rule passes outside a benchmark. Python gets its own reading of what a change leaves behind: `breakpoint()` and a debugger call fail as `debugger`, `print()` is advised as `console`, an `except` that catches everything and does nothing fails as `swallowed-error` while passing on one named exception is advised as `empty-catch`, and a public name no other file imports, from `__all__` or else a name with no leading underscore, is advised as `unused-export`. An import nothing in its file uses is advised as `unused-import`, unless a string names it, it is marked `noqa`, or the file is a package's `__init__.py`. On eight well-kept Python projects the gate fails 13 of 159 recent commits (8.2%) and catches 780 of 800 planted problems (97.5%) ([record](../benchmarks/quality/records/calibration-2026-11-12-python.md)). A benchmark records the gate's verdict for each draw, and a draw is a strict success only if the hidden tests pass, its tests are valid and the gate passes. A C# file the grammar cannot follow because an `#if` splits a declaration or an expression is also parsed as the build that keeps the first branch of each conditional, with the other branches blanked so every line stays where it was (`scripts/lib/quality/csharp-preprocess.mjs`). That build is used when it leaves fewer lines unread, and the branches it leaves out count as unread, so a change inside one is still reported as not analyzed.

C++ is read in `.cpp`, `.cc`, `.cxx`, `.hpp`, `.hh`, `.hxx` and `.h` files; a `.c` file is not covered. Its functions, methods, constructors, destructors, operators and lambdas are scored by the same SoMi-CC v1 rules and limits, each named with its class (`Cache::Insert`), and overloads are matched by signature. The parameters with a default count as one, as Python's do. Its files are held to the file limits, and copies are looked for among C++ files only. A macro in front of a class's name or a function's type, or alone on an unindented line, is blanked before the parse, with every line and column left where it was (`scripts/lib/quality/cpp.mjs`). Other lines the parser cannot follow are named in one `unanalyzed` finding per file, and the functions around them are still scored; a function that holds such a line is not, and nor is the total of its file. A C++ file named `*_test`, `*_unittest`, `test_*` or `*Test`, or in a test folder, gets the test limits. The rules that read C++ are `condition-complexity`, `repeated-short-copy`, `no-test-change`, `commented-out-code`, `unreachable-code`, `identical-branches`, `identical-functions`, `broad-catch` (a `catch (...)` that neither throws, passes the exception on nor logs), `empty-catch`, `nested-ternary`, `class-methods`, `class-lines` and the suppressions; the rest do not. They fail or advise as they do elsewhere, but for the two class limits, which are advice.

The C++ rules were measured on leveldb, spdlog, fmt, re2 and googletest ([record](../benchmarks/quality/records/calibration-2026-12-26-linters.md)).

### Linters

The gate's own rules look at shape: size, nesting, copies. A linter knows a language's own traps, so each file the gate scores is also given to the linter for its language, at commit, pull request and repo scope (`scripts/lib/quality/lint.mjs`, with one `lint-*.mjs` module per linter). A finding is `lint:<linter>/<rule>` with its file, line and message.

| Linter | Languages | How it runs | Licence |
|---|---|---|---|
| ESLint 10.17.0 with typescript-eslint 8.77.0 | JavaScript, TypeScript, JSX, TSX | bundled into one file, in a worker thread | MIT; the packages bundled with it are MIT, ISC, BSD, Apache-2.0 or BlueOak-1.0.0 |
| Ruff 0.17.8 | Python | its WebAssembly build, in a worker thread | MIT |
| clang-tidy 23.1.8 | C++ | the program `somi linters install` downloads, on copies of the files | Apache-2.0 WITH LLVM-exception |
| Roslynator 5.1.0 | C# | SoMi's own runner, which calls the analyzers with the compiler of the newest .NET SDK, 8 or later | Apache-2.0; the runner is SoMi's, MIT |

- **What ships.** ESLint, TypeScript 6.0.3 (Apache-2.0), Ruff, the TOML parser smol-toml 1.9.1 (BSD-3-Clause), the C# runner and the Roslynator analyzers are in `scripts/vendor/linters/`, each folder with its licence texts in `LICENSES.txt`, and need no install step or network. `manifest.json` holds each file's SHA-256, and as for the parser the bytes that are hashed are the bytes that run. `scripts/vendor-linters.mjs` rebuilds them from pinned packages, and the C# runner's source is beside its built file.
- **What is downloaded.** clang-tidy is 192 MB unpacked on Linux and differs per platform, and the plugin installs by git clone. `somi linters install` fetches the archive pinned in `clang-tidy/downloads.json`, checks its SHA-256 before unpacking, and stores it in the user's SoMi data folder. Nothing downloads without that command. Few users would know to run it, so the end-of-turn hook has the agent ask once a session, and run it on a yes; a no is kept.
- **Nothing from the repository by default.** A linter gets the texts of the files and SoMi's `defaults.json`. It reads no lint config, plugin, build file or compile database, and a comment that sets rules is not applied. C# is not built, because `dotnet build` would run the project's build scripts, and the analyzers still report where a package reference is missing. clang-tidy sees no headers, so its defaults hold no rule that needs one: in its copy of a file an `#include`, however it is written, does nothing, and neither does a line marker such as `# 1 "a.h" 1 3`, which would pass the code off as a system header's. A `NOLINT` counts only in a comment, where the gate reports it, and not in a string or inside a name.
- **The project's config, where the user trusts it.** Loading an ESLint config runs the repository's code, and a cloned project must not be able to switch that on. So `quality.lint.project_config` is a list of folders in the user's global file only. In a repository under one, with links resolved, the project's config goes on top of SoMi's: its value for a rule wins and the other rules keep SoMi's ([configuration](configuration.md#linters)).
- **Errors and warnings.** An error fails a change and a warning is advice; Roslyn's info and hidden levels are not reported. In the defaults a rule is an error only when it points to a likely defect and flagged at most 5% of the calibration projects' product files, test files and recent commits ([record](../benchmarks/quality/records/calibration-2026-12-26-linters.md)). Every other rule is a warning.
- **When a linter cannot run.** A missing clang-tidy or .NET SDK is one `lint-unavailable` warning that says how to fix it. A linter that starts and then crashes, prints no readable report or cannot load a config is one `lint-failed` violation with the linter's name and the first line of its error. The linters share the gate's time limit.

## Trust model

A **boundary** stops an attacker. A **signal** only tells someone to look. SoMi keeps the two apart and stops hardening signals against the agent's own evasion.

| Attacker | Example | Boundary | Signals |
|---|---|---|---|
| Prompt injection in repository content | An issue tells the agent to pipe a download into a shell | OS sandbox, network allowlist, credential deny | Tripwire hooks, reviewer |
| A hostile cloned repository | Malicious `.claude/settings.json`, `.mcp.json`, git hooks | Sandbox-protected paths. Do not auto-trust MCP servers from a repository | Policy-file signal routes the security lens |
| The model itself | Evades a guard, edits its own policy, weakens a test | Sandbox, a fresh reviewer on the git diff, the maintainer's push | Hooks, escalation |

Limits to keep in mind:

- **Claude Code:** the sandbox wraps shell commands only. File tools, hooks and MCP servers run outside it. For untrusted repositories, run the whole agent under the sandbox runtime or in a container.
- **SoMi's tools:** because MCP servers run outside the sandbox, they never run project commands. `somi check` runs in the sandboxed shell, and nothing depends on it having run except what the pull request text says.
- **Project commands:** `somi check` runs commands from `somi.check.json`, which a cloned repository can supply. That is the same trust as running its `npm test`, which is why it belongs inside the sandbox.
- **Copilot CLI:** the local sandbox is in public preview, allows outbound internet by default, and offers a bypass prompt that only managed settings can disable. A command hook that times out fails open. Sandbox settings are not supported in repository-level files, so set them with `/sandbox`.
- **Native Windows:** no OS sandbox for agents. `somi doctor` fails with the WSL2 remedy.

The sandbox is recommended, not required: session start warns loudly when it is off. It should become required once Copilot's sandbox leaves preview.

## Hosts

| Capability | Claude Code | Copilot CLI | VS Code and cloud agent |
|---|---|---|---|
| Default lane and CLI | Yes | Yes | Instructions only, CLI in a terminal |
| Tripwire hooks | Plugin `hooks/hooks.json` | The same plugin file: Copilot CLI runs Claude-format plugin hooks, the stop hook included | Not assumed in VS Code |
| Staged workflow | `/somi-deliver`, from the plugin's `workflows/` | `/somi-deliver`, registered at session start by an extension in the user's Copilot folder, in experimental mode | Steps only |
| OS sandbox | `/sandbox`, profile in `profiles/claude.json` | `/sandbox enable` | Host settings |
| Reviewer model tier | Per subagent | Host default unless config names one | Host default |

Hook denials exit 2, which both CLIs treat as a deny. Hook output carries both hosts' documented fields, because each ignores the other's.

## Tiers

Low, medium and high, mapped to models per environment in config. Claude Code has defaults. Copilot has none, because its models vary by plan, and an unmapped tier runs on the session's model and says so. `main` says which tier the conversation runs on, medium by default. A `ceiling` caps every tier.

A tier may also carry an effort, as `{ "model": "opus", "effort": "xhigh" }`. SoMi sets none by default, so the host's own choice stands, and an effort the host does not take is ignored and named by `somi doctor`. A capped tier takes its model and its effort from the same place. The [guide](configuration.md#an-effort-for-each-tier) lists the levels.

| Role | Tier |
|---|---|
| The conversation, work the user calls sensitive, and fixes after a security signal | `main`, medium by default |
| Code work | medium, in the conversation or in the staged build, and one tier up when its checks fail |
| Finding files and running checks | low |
| Real issues, planning | medium |
| Design, security review | high |
| Code review | medium |

`somi setup` writes the session's agent to the user's own agent folder, with the model, and on Claude Code the effort, for `tiers.main`, for a user who wants the conversation on a tier other than the session's. Shared files stay free of model names. On Claude Code a live check showed that model holding across follow-ups, with the conversation kept. Copilot CLI documents the same and it has not been confirmed live, because the account used for checks serves Auto only.

The `apply-tier` hook sets a SoMi worker's or reviewer's model, and on Claude Code its effort, from its name, so it needs no state and a tier does not depend on an agent remembering it. A reviewer's model and effort come from the user's global config only, so an effort the session passed for one is dropped. It rewrites and never denies, because a denied agent on some hosts does the work inline. On Claude Code it also keeps those agents in the foreground, because one in the background cannot ask for a permission, so a reviewer's diff command is denied and it reviews blind.

What each host does with these:

| Mechanism | Claude Code | Copilot CLI | VS Code |
|---|---|---|---|
| Session agent's `model` | Holds across follow-ups, and `--model` overrides it | Documented to outrank `--model` | The agent dropdown applies it |
| Worker above the main model | Runs | Runs, unless the session is on Auto | Refused, and the subagent does not run |
| A subagent's effort | Set by the hook, and by `/somi-deliver` for each step | Set by `/somi-deliver` for each step; no documented option sets it elsewhere, so a worker keeps the session's | Not set |
| Named model not available | Falls back by alias rules | Falls back to the session's model silently | Reports which models are available |
| A real fork keeps the conversation | Yes, on the same model as the parent | Session fork only | No |

Only billing proves a tier. On a Copilot account using automatic model selection, a live run showed a worker's completion event naming its configured model while its model calls went to the one Auto chose. The benchmark therefore reads spend per model from each result.

## Shards

`somi slot <step> <plugin:component>` inspects an installed plugin and writes a binding to config. There is no typed contract, because a model consumes the output and tolerates drift a schema would reject, and SoMi's own check handles what matters:

| State | Read shard | Write shard |
|---|---|---|
| Unchanged | Runs | Asks, then runs |
| Plugin updated | Runs, and says so | Held until confirmed |
| Component gone | Skipped with a notice | Skipped with a notice |
| Committed in a project, unconfirmed | Skipped until `somi slot --confirm` | Same |

Shard output is treated as data, under a plan already fixed. A named step reaches its shards when SoMi's tools answer for that step. SoMi never installs a plugin for you.

## Left out on purpose

- **A step engine, a journal and a workflow cursor.** See the top of this page.
- **Size forecasts before coding.** They were wrong too often to route on.
- **A dashboard and parallel work items.** Deferred, not rejected.
- **Generated context files.** Studies show they raise cost and lower success.
- **Skills that restate what a current model knows.** Most software-engineering skills measured no effect, and the harm came from templates.

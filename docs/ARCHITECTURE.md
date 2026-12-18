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
       security signals on the diff: the security reviewer on the high tier, and the fix here, on the
       conversation's tier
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

`workflows/deliver-stages.js` runs large work in code: a scout on low that reports the files, the size of the change and facts about the code; a reproduction for a bug kept only if running it fails; and a plan on medium that keeps work to one milestone unless it is several hundred lines or the request names stages, quotes the request, names the request lines each milestone covers, and lists what the request defers or leaves to the maintainer. A request line no milestone took is added to the last one. Each milestone gets the user's rules written as tests on medium, a build on medium, and a check whose commands report exit codes the code reads; a failed check gets one repair on the same tier and then one climb. A long run is reviewed once at its midpoint. Once every milestone is built, the trace on medium checks the code against each line of the request; the reviewers read the whole change, each also through the architecture lens, while a cheap agent lists the places the change meets the outside world; and the hardening stage on medium fixes their findings at every severity and what the request implies but never states, in the security floor's terms, and the final check runs every rule test, confirms each rule file is unchanged and runs the project's suite; a hardening that changed the tree is reviewed again. A defence that only adds protection is applied, and a fix that would change stated behaviour is returned as `needs_decision`. A line the trace could not meet gets one build on the tier above, with a failing test for each, and counts as met only when that build left nothing and the final checks pass. That close-open build is gated on an executed test, not on the trace's say-so, because a model reading code against a spec over-flags correct code: the trace returns `tests_command`, the command that runs only its own test file, a check on low labelled `check open lines` runs it once, and the build runs only when it exits non-zero, a command that cannot run included. The trace, the close-open build, the defences and the review fixes put their tests in one shared file per run, which the first of them to write a test names and each later one adds to, so a run does not leave a new test file per stage; the rules stage's file per milestone stays apart and locked. A locked file a later stage changed is audited once per copy rather than stopping the run: `somi rules --audit` counts its test cases, assertions and skip marks against the copy and refuses any drop, any new skip, a NUL byte, a file that is not a regular file, or a diff too large to show whole, and the counts, the diff and the kept copy come from one read, a fresh medium agent judges the diff against the rules, the tests must pass, and only then is the copy renewed. Reviewers, in the workflow and out of it, start no test runner of their own, since a second run in the same checkout broke a coverage run. A builder meets the quality limits by restructuring, never by rewriting an expression into a form the gate's count does not see, which the gate's `disguised-condition` and `single-item-chain` look for. With no command, or with the tests passing, the lines stay open, the run ends `needs-attention`, and `trace.close_open_skipped` says why. The relay stages, the ones that run commands and report (every check, the rule-file copy, `check repro`, each review plan and the shard runs), pass `effort: 'low'`, which Copilot receives as `reasoningEffort`; every stage that judges or writes runs at the session's effort. A Blocker or Major that the last review still finds gets one round of fixes on the start tier and one more review; what survives it goes to the user. A run that goes back unfinished costs the user a session to finish it, so what a stronger model can still close is closed first, and each of these is one attempt, so the run cannot loop. Started on a brief from `/somi-brief`, the workflow takes the brief's requirements as the request's lines, gives the scout the brief's files and test command as facts (the checks run the command the scout ran, never the brief's, so a brief that did not come from the user cannot choose what runs), gives the plan the brief's out-of-scope list as deferred, gives the rules stage and the trace its acceptance checks, gives every stage its conventions, and gives the hardening's list its boundaries as rows. The run is `done` only with every milestone built, the checks passing, no open Blocker or Major and nothing awaiting a decision. The result puts what the session acts on first. The rules stage is there because a build checked only by its own tests passed while it broke rules set in an earlier message. The end loop is there because, on every unsolved live run, a stage had found the deciding gap and nothing acted on it. A host starts a workflow only on the user's say-so, never on a tool's advice, so it runs when the user types `/somi-deliver` (`/somi:somi-deliver` on Claude Code). Claude Code reads the file from the plugin. Copilot CLI loads workflows only from an extension, and it reads one from the user's own folder as well as the project's, so the session-start hook writes `$COPILOT_HOME/extensions/somi/extension.mjs` (`~/.copilot` by default) once for every project and rewrites it when the plugin moves. It runs the same file through `scripts/lib/copilot-workflow.mjs`, and when the plugin is gone it loads with nothing registered. A session that started before it was written gets it after `/clear`, and Copilot runs workflows in experimental mode. `"copilot": { "workflows": false }` in the global config turns it off, and SoMi never overwrites an `extension.mjs` it did not write. Copilot lists plugin commands by their plain names, so there it is `/somi-deliver` and never `/somi:somi-deliver`. The models come from the user's config in the workflow's args, because the file names none.

`scripts/lib/workflows.mjs` says what each route is: its kind, tier, role text and skills. Role text is in `library/roles/`, expertise in `library/skills/`, and review lenses in `library/lenses/`. A host lists only the commands, the agents and `somi-expertise`, at most 15 entries and 8,000 characters, and a test holds that, because hosts silently drop descriptions past a budget. Nothing in the library costs anything until it is used, except the code-craft skill: a session-start hook of its own, `hooks/session-start/inject-craft.mjs`, hands it to the model in every session, because the model calls `somi_route` on only some of its work. It is a hook apart from the digest's because a host caps each hook's context, and Claude Code replaces a string over 10,000 characters with a short preview.

An addition has to earn its place with a paired test: at least 15 points on 15 tasks, no regression on control tasks, and at most double the tokens. Existing items get one model generation before the same test applies. Deliver's post-build stages are existing items: the trace, close open lines, enumerate, harden, check decisions, check safe verdicts and apply defences each get their own leave-one-out test at every new model pin, run in the benchmark as described in [`BENCHMARK.md`](BENCHMARK.md). A security-facing stage (enumerate, harden, check decisions, check safe verdicts, apply defences) is removed only on a published record that shows no loss on the security tasks.

## State

Nothing here steers the work. These files only remember what happened, so a new session, a compacted one and `somi pr` can read it. The tools write everything under `.somi/state/`, and the protected-path hook denies a model's writes there.

- **`reviews.jsonl`:** one line per review pass: the tree it covered, the verdicts and the findings.
- **`pause.json`:** a pause `/somi-pause` asked for, with the session's note and the staged workflow's checkpoint. `/somi-resume` marks it resumed and keeps it, so a failed start can be tried again, and `somi resume --clear` removes it once the work runs. Until it is resumed, `somi pause --status` exits 3, which the staged workflow reads after each milestone's checks, and the end-of-turn check waits.
- **`ledger.md`:** decisions and constraints that must outlive the context, at most 40 lines and 6 KB. Compaction drops rules and scope limits first, and what gets re-injected survives, so this comes back at every session start and with every route. It belongs to one piece of work: closing a brief clears it, and a new plan starts it empty. The staged workflow passes it to its stages as notes that give way to the request and the user's own words.
- **`prompt.txt`:** the user's latest message, kept by a prompt hook so that routing and briefs can read the user's own words. It is overwritten by every prompt and never leaves the machine.
- **`prompts.json`:** the same session's messages, for a worker or workflow stage, which starts with none of the conversation. Routing writes the earlier ones to `earlier.md`, and a brief or a workflow names that file instead of quoting them, so the agent passing it on does not copy them out on the conversation's model. A later message wins where they disagree. Host notices that arrive as a user turn, such as a background task finishing, are not kept. The first message always stays, then the newest up to 24 messages and 64 KB. A new session starts it again, and with no session id from the host nothing is carried over. On M02 and M04, the two `/somi-deliver` draws that failed broke decisions stated only in the first message.
- **`check.json`:** the last `somi check`, so a pull request can say whether the full suite passed on this code.

A brief hands work to `/somi-deliver` at about 400 changed lines or more, or when the request names stages, and to plain SoMi below that: on one 180-line change the staged run took 24 minutes and wrote about nine test lines for each line of product code.

`.somi/brief.md` holds a brief `/somi-brief` prepared, at most 200 lines, 16 KB and 40 requirements. SoMi never builds from, saves over or deletes a brief the repository ships: one committed at `.somi/brief.md` in any letter case, behind a `.somi` that is a link, or inside a `.somi` committed as a submodule. A project's own committed `.somi/config.json` does not count. `somi brief` and `somi_brief` refuse one with no goal, no numbered requirements, no handoff, or open questions left, because a brief that leaves a choice open sends the builder back to guessing. Its decisions go to the ledger as it is saved. Its requirements become the staged workflow's request lines, one for one, so the plan, the trace and the hardening cite the brief's own numbers; a bare `/somi-deliver` builds it, and a later routing call in the same turn does not start the workflow again. Closing it clears the ledger unless a plan owns it.

`.somi/plan.md` holds an approved plan, at most 200 lines and 16 KB, and `somi plan --done N` marks a milestone in place. `somi status` and `somi pr` render every other view on demand. There are no progress or diary files, because an oversized state file is its own failure: one 4.x plan reached 11 MB.

## Review policy

| Rule | Value |
|---|---|
| Review at all | Only if a signal fired, the work is always reviewed, or the user asks |
| Reviewers | One per change: a code reviewer on medium, or on a boundary a security reviewer on the high tier that also reviews the rest of the change. The user's own config may put the security reviewer on medium with `review.security_tier`, and a security review the user asks for runs on high regardless. A project's config cannot lower these |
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
| `somi check` | Every commit | 60 s | Syntax, JSON and pipefail lint on changed files, conflict markers, planning-id and optional model-name gates on added lines, a readable review record, the quality gate at commit scope, affected tests, and your `fast_cmd` |
| `somi check --full` | Every push | None | The above with the quality gate at branch scope, plus your full suite |
| `somi pr` | The pull request | None | Refuses the text when the branch fails the quality gate, or when a review it needs is missing. `--unreviewed` goes ahead without the review and says so. Nothing goes ahead below the quality bar. |
| Release | Ship | None | The full suite, plus the benchmark |

Affected tests come from `somi.check.json`. A code file no key covers falls back to `full_cmd`, within the budget.

Mutation testing is diff-scoped and covers security-relevant code only: `npm run mutate` flips an operator on each changed line of the path, state, policy, signal and hook files, and names what the mapped tests missed. Run it before a push when one of those files changed. It runs every mutant, several at once, and its summary says how many ran out of how many there are. It passes only when all of them ran and were caught: a mutant left out by `--max`, one whose tests timed out, and one in a file with no mapped tests each fail the run.

## Quality gate

`somi quality` holds a change to code-quality limits. It scores only what the change touches, against the version before it, so an old codebase is not failed on day one and nothing gets worse:
- **Functions:** a change may not take a function over a limit, whether it is new or was within the limit before. A function already over a limit that gets worse is a warning, as SonarQube treats an existing issue, until it grows past the growth limit: 10 in complexity or 40 lines in one change. Names taken through a destructured parameter, as `function f({ a, b, c })` takes three, are counted as options and are advice past 6. An anonymous function is traced back through the change by its lines, so lines added above an old callback, or an edit to its first line, do not make it new.
- **Files:** a change may not take a file over 100, nor add more than 25 to one file in a commit or 100 in a pull request. That stops a function being split apart just to pass, while a branch can still add a new module. A function moved unchanged from another file the change touches is not added, so a file can be split into modules in one commit. It counts as moved only when its text, trimmed line by line, occurs no more often after the change than before: a copy, or a function changed on the way, counts in full.
- **Scopes:** `--scope commit` scores what a commit adds to the last commit. `--scope pr`, the default, scores the branch since it left the shared history, which is what a pull request holds. `--scope repo` is a report on the whole codebase as it stands, for a cleanup or a refactor. It scores every function and file and every copy in product code, with no before to compare with, and lists the worst first. `somi check` and `somi pr` take only the change scopes. Every limit is shared except the per-change one, and either scope can override any limit under `quality.commit` or `quality.pr`. A benchmark scores a whole draw as a pull request.
- **Copies:** in product code, a fragment of 100 tokens or more inside functions, with names and literals normalised, fails when the change makes it occur more often than before. Short seeds are chained into one copied region with small gaps allowed, so a copy with a line changed or inserted is still one copy, reported with its similarity. JavaScript and TypeScript are compared with each other, and C# with C#. Counting before and after does not depend on how git pairs the lines, and a seed counts as an idiom only if it was common before the change, so making many copies at once does not hide them.
- **Coupling:** the gate reads the import graph of every JavaScript and TypeScript file from its text and compares it before and after the change. A new runtime import that closes a loop between modules that did not reach each other before fails; one inside a loop that was already there is advice, and a file git pairs as renamed keeps its loops. `quality.forbid_imports`, as `[{ "from": "src/ui/", "to": "src/db/" }]`, names folders that must not import others; either config file may set it, since a rule only adds a restriction. A module others import that comes to import more than 15 of the repository's modules, and a name a change exports that no importer takes, are advice. Only relative imports are followed, so a path alias is not seen. Python's imports are read as well: a new loop there is advice, because Python's calibration projects went over 5% on it, and `quality.forbid_imports` holds Python and C# imports too.
- **Hasty code:** in what a change added, a focused test (`.only`, `fit`), a `debugger` statement and, in TypeScript product code, a cast that switches the checker off (`as any`, `as never`, `<any>`, or a double cast through `unknown` or `any`) fail. Well-kept TypeScript projects added such a cast in 2 of 126 recent commits. A catch that is empty without a comment, only logs, or rethrows the same error, a skipped test, a test that asserts nothing, `console.log` in product code, a local or trailing parameter nothing reads, and a function that only passes its own parameters on to another are advice.
- **Design:** in product JavaScript, TypeScript and Python, a change may not take a class over 20 methods or 400 lines of code, an interface, object type or abstract class over 15 members, or write or grow a switch, match or if/else-if chain that tests a value's type past 2 branches. Each limit fires on at most 5% of what it checks in the calibration projects. A class, interface or type switch already over its limit warns only when the change makes it bigger. Each is matched to its old version by where its first line was before the change, so lines added above it do not make it new, or by its name when the name is real and unique on both sides. In C# the interface and type-switch limits fail too, and the two class limits are advice, because C#'s calibration projects went over 5% on them. Class cohesion (LCOM4), dependency direction and flag arguments fired too often on known-good code in 5.4.0 to fail a change; 5.5.0 brings them back as `class-cohesion`, `io-import-added` and `flag-argument`, [listed below](#checks-added-in-550).
- **Advice:** a warning fails nothing. Which rules fail and which advise is fixed in the code, not configuration: a rule fails only once calibration on known-good projects shows it rarely fires on them.
- **Suppressions:** a newly added `eslint-disable` or `@ts-ignore`, a C# `#pragma warning disable` or `[SuppressMessage]`, or an `@SuppressWarnings`, fails unless it states a reason. A file-wide switch such as `# pylint: skip-file` never counts as reasoned. In a benchmark every one fails.
- **Time:** the gate may run for 300 seconds, or `quality.timeout_seconds`, from 10 to 1800, before it counts as failed. The user's file sets it either way, and a project's may only lengthen it. The end-of-turn hook asks the host for 1860 seconds, because a host that cuts a hook off ends the turn as if it passed: Copilot CLI's default is about 30 seconds. A gate that ran out of time is reported as that, not as code over a limit, and `somi check` starts its tests' budget after the gate. A single file the parser cannot finish within 5 seconds is left unanalyzed.
- **Unreadable code:** code the parser cannot follow, or nested too deeply to walk, warns in a project, because a grammar can lag valid syntax, and fails in a benchmark.
- **Skipped:** docs, examples, demos, playgrounds and generated files: minified `.min.js` or `.min.css`, or a marker in the first five lines (`@generated`, Go's `Code generated … DO NOT EDIT`, or .NET's `<auto-generated`, which EF Core writes atop each migration designer file and model snapshot). The report lists every file it skipped and every file in a language it has no grammar for, so a pass is not mistaken for a check. In a benchmark a skip the change could have earned does not count: a file the change added, or one that gained its generated marker in the change, is scored. One kind of generated file is treated apart in a benchmark: an EF Core migration designer file or model snapshot in the shape EF writes, under `Migrations/`, with its marker, its attribute and base class, and nothing outside the one method EF writes but its using lines, namespace, attributes and class line. It is scored for complexity only, so its length, its repeated model configuration and EF's pragma fail nothing while logic hidden in it still meets the limits, and the result names it under `generated`. Any other file with a marker is scored in full in a benchmark, and its findings carry `generated_claim: true`, so a pull request review can show them apart from code a person wrote. Skipping a generated file from scoring does not mean its schema change was reviewed. The copy comparison reads at most 3,000 other files and the import graph 10,000, and the report says when it stopped short.
- **Files:** a file that crosses 400 lines of code or 40 functions, or gains more than 300 lines in a commit or 1,000 in a pull request, is advice. A test file is held only to the complexity limits.
- **Stylesheets:** nesting depth, chained selectors, ID selectors and `!important`.

### Checks added in 5.5.0

5.5.0 adds 55 checks from the 2026-12 code quality research, each measured on the 12 JavaScript and TypeScript, 8 Python and 3 C# calibration projects for its languages ([record](../benchmarks/quality/records/calibration-2026-12.md)). The rule for which ones fail is fixed in `scripts/lib/quality/findings.mjs` and is not configuration: a check fails a change only when the share of what it checks that it flagged at HEAD, counted in the check's own unit and in files, and the share of recent commits it reported on are each at most 5% on every corpus it applies to. Every other check is advice, always reported and never failing a change. None was dropped. A later release may move an advice check to failing once a benchmark shows it pays. A check with a threshold keeps the research's value at strict, is a third looser at standard and near the 99th percentile of the calibration projects at relaxed, and a project's config may only tighten it ([configuration](configuration.md#checks-added-in-550)).

| Check | What it flags | Languages | Fails or advises |
|---|---|---|---|
| `commented-out-code` | an added comment whose text is code, not prose | JavaScript, TypeScript, Python, C# | fails |
| `todo-added` | an added TODO, FIXME or XXX with no reference to where the work is tracked | JavaScript, TypeScript, Python, C# | advice |
| `empty-function` | an added named function whose body is empty with no comment, or only says it is not implemented | JavaScript, TypeScript, Python, C# | advice |
| `unreachable-code` | a statement after `return`, `throw` or `raise`, `break` or `continue` in the same block | JavaScript, TypeScript, Python | fails |
| `identical-branches` | a condition tested twice in one chain, two branches with the same body, or every branch the same | JavaScript, TypeScript, Python, C# | advice |
| `identical-functions` | two functions in one file with the same body of three or more lines | JavaScript, TypeScript, Python, C# | fails |
| `throw-literal` | a `throw` of a literal instead of an error object | JavaScript, TypeScript | fails |
| `broad-catch` | a handler that catches every exception and neither raises nor logs it | Python, C# | advice |
| `rethrow-loses-stack` | `throw ex;` of the caught exception, in place of `throw;` | C# | fails |
| `lost-cause` | a new error raised in a handler without the error it caught | JavaScript, TypeScript, Python | advice |
| `mutable-default` | a parameter whose default is a mutable object | Python | fails |
| `unused-private-member` | a private member its class never uses | JavaScript, TypeScript, Python, C# | fails |
| `explicit-any` | `any` written as a type | TypeScript | advice |
| `non-null-assertion` | a postfix `!` that tells the checker a value is not null | TypeScript | advice |
| `condition-complexity` | an expression with more boolean and conditional operators than the limit | JavaScript, TypeScript, Python, C# | advice |
| `nested-ternary` | a conditional expression inside another | JavaScript, TypeScript, Python, C# | advice |
| `magic-number` | a literal in a product-code function equal to a named constant of the same file | JavaScript, TypeScript, Python, C# | fails |
| `trivial-assertion` | an assertion in a test that cannot fail | JavaScript, TypeScript, Python, C# | fails |
| `async-void` | an `async` method that returns `void`, other than an override, a virtual method or an event handler | C# | fails |
| `inheritance-depth` | a class with more of the repository's own ancestor classes than the limit | JavaScript, TypeScript, Python, C# | fails |
| `no-test-change` | a change that adds more product lines than the limit and touches no test file | JavaScript, TypeScript, Python, C# | fails |
| `test-heavy-change` | a change that adds at least 20 product lines and more than the limit times as many test lines | JavaScript, TypeScript, Python, C# | advice |
| `test-files-added` | a change that makes more new test files than the limit | JavaScript, TypeScript, Python, C# | advice |
| `disguised-condition` | a list passed to `every(Boolean)` or `some(Boolean)` in product code: `&&` or `\|\|` hidden from the condition count | JavaScript, TypeScript | fails |
| `single-item-chain` | a one-item list in product code that only feeds an array method such as `filter`, `map` or `join` | JavaScript, TypeScript | fails |
| `css-duplicate-property` | a block that sets one property twice, other than a fallback | CSS | fails |
| `css-duplicate-selector` | a selector repeated among the rule sets of one parent | CSS | fails |
| `css-empty-block` | an empty block | CSS | advice |
| `css-shorthand-override` | a shorthand set after one of its longhands in the same block | CSS | fails |
| `repeated-short-copy` | a copy of six lines or more inside functions that the change makes occur in three places | JavaScript, TypeScript, Python, C# | fails |
| `trivial-comment` | a comment above an added function that only repeats its name | JavaScript, TypeScript, Python, C# | fails |
| `degenerate-override` | an added override that is empty or only throws, where the base method does work | JavaScript, TypeScript, Python, C# | fails |
| `interface-widened` | a member added to an existing interface as optional, or stubbed in an implementer | TypeScript, Python, C# | fails |
| `speculative-interface` | an added interface or abstract class with at most one implementation | TypeScript, Python | advice |
| `contract-changed` | an exported name removed while a module the change did not touch still imports it | JavaScript, TypeScript, Python | fails |
| `override-arity` | an override that drops a parameter of the base method or requires a new one | JavaScript, Python | fails |
| `concrete-override` | an override of a base method that already has a working body | TypeScript, Python, C# | advice |
| `repeated-type-switch` | the same type switch, or a branch on the same discriminant, in more than one function of a file | JavaScript, TypeScript, Python, C# | fails |
| `module-state` | added module-level state that a function writes | JavaScript, TypeScript, Python, C# | fails |
| `shared-code-changed` | an edit to an exported name that modules in two or more top-level folders import | JavaScript, TypeScript | fails |
| `unused-interface-surface` | an added function that reads only a small share of an interface-typed parameter | TypeScript, C# | advice |
| `io-import-added` | a module with no I/O import gaining one: the dependency direction check | JavaScript, TypeScript, Python, C# | fails |
| `class-cohesion` | a class whose methods split into more groups than the limit (LCOM4): methods join a group by sharing a field or calling each other | JavaScript, TypeScript, Python | advice |
| `flag-argument` | a boolean parameter that only selects between two branches of the function | JavaScript, TypeScript, Python | advice |
| `base-names-derived` | a base class whose body names one of its own subclasses | JavaScript, TypeScript, Python, C# | advice |
| `export-growth` | a change that adds more exported or public names to one module or class than the limit | JavaScript, TypeScript, Python, C# | advice |
| `double-negative` | a negated negative name, or a negated `if` condition that has an `else` | JavaScript, TypeScript, Python, C# | advice |
| `env-read` | an environment variable read outside the modules that configure the program | JavaScript, TypeScript, Python | advice |
| `scoped-short-name` | a name of one or two letters whose scope spans many lines | JavaScript, TypeScript, Python, C# | advice |
| `query-name-writes` | a function named as a query (`get`, `is`, `has`, `find`) whose body writes state | JavaScript, TypeScript, Python, C# | fails |
| `sleep-in-test` | a sleep or timer wait with a literal argument in a test | JavaScript, TypeScript, Python, C# | fails |
| `numbered-sibling-name` | a name such as `name2` or `nameNew` declared beside `name` | JavaScript, TypeScript, Python, C# | advice |
| `bare-error` | a new error thrown with no message, or a Python raise of the plain `Exception` | JavaScript, TypeScript, Python | fails |
| `null-collection` | a function that returns a collection on one path and null on another | JavaScript, TypeScript, Python, C# | fails |
| `dependency-spread` | a change that makes more product files than the limit import one third-party package that at most the limit's files imported before, such as a new package or an SDK kept behind an adapter; a package one of the repository's own package.json files names is not third-party | JavaScript, TypeScript, Python | fails |
| `established-dependency-spread` | the same spread of a package that more product files than the limit already imported before the change, such as the project's UI library or framework: composition, not new coupling | JavaScript, TypeScript, Python | advice |
| `single-use-indirection` | an added private function, class or interface with one reference and a body of one or two statements | JavaScript, TypeScript, Python, C# | advice |
| `hotspot` | complexity added to a file that is both complex and among the most often changed | JavaScript, TypeScript, Python, C# | advice |
| `co-change` | a change that touches a file without the partner it nearly always changes with | JavaScript, TypeScript, Python, C# | advice |
| `uncovered-added-lines` | added lines the project's own `lcov.info` or `coverage.xml` marks as not run | every language, with a coverage report | advice |

The history checks, `hotspot` and `co-change`, read a window of at most the last 1,000 commits, back from the merge base (from the head at repo scope). Full history is not required: they run in a shallow clone when no commit in the window is a shallow boundary, which takes 1,001 commits from the merge base or a history that ends at its first commit: a CI or cloud checkout gets it with `git fetch --no-tags --deepen=1001 origin <base>` after a depth-1 fetch, as [Hosts](hosts.md#the-history-window) describes. A window cut short (`shallow`), a partial clone (`partial`), no history (`no-history`) or a window git cannot read (`unreadable`) makes them skip with a warning that carries that `reason`, never fail; a coverage report `uncovered-added-lines` cannot use is `coverage-report`. `somi_quality` reports the skips as `coverage: { complete, skipped: [{ check, reason, message }] }`, and they change neither `ok` nor the top-level `complete`. `uncovered-added-lines` reads the project's own `lcov.info` or `coverage.xml`, at the root or in a folder above a changed file, and is silent when there is none. On planted cases every check caught every one; the false alarm rate is the shares in the record.

5.5.0 also widens checks that were there before: `log-only-catch` reads a C# catch whose only statement logs, through `_logger`, `Log` or `Console` in any letter case; a C# `params` parameter is counted once; `unused-import` reads JavaScript and TypeScript, and `unused-binding` Python and C#; `skipped-test` and `test-without-assertion` read Python and C#, `rethrow-catch` Python, and `console` C#; and the `repo` report gives the share of product code in each complexity band. Several presence rules are written as tree-sitter queries checked against their vendored grammar.

Complexity is SoMi-CC v1, which follows SonarSource's cognitive complexity. A function nested in another is scored as its own unit, starting at the control-flow nesting around it: under Sonar's rule a test file's `describe` block would be one function.

| Kind | Cognitive | Nesting | Lines | Parameters |
|---|---|---|---|---|
| Function | 15 | 4 | 60 | 4 |
| UI component | 15 | 4 | 150 | 4 |
| Test | 8 | 3 | 150 | 4 |

No study ties these numbers to defects. They were calibrated on 12 well-kept projects ([record](../benchmarks/quality/records/calibration-2026-11-06.md)) and checked again with the newer rules on 15, three of them C# ([record](../benchmarks/quality/records/calibration-2026-11-12.md)). The gate catches about 97% of injected smells (1,618 of 1,658). Most of what it misses is in files the parser cannot follow, which it reports. It fails about 14% of those projects' own recent commits, mostly on real findings. A copy shorter than about ten lines is not caught by default. These defaults are the `strict` level. A user who wants a looser gate sets `quality.level` to `standard`, which loosens each limit by about a third, or `relaxed`, which puts the function limits near the 99th percentile of the calibration projects' functions. No level allows a new suppression or loosens the rules that are not limits, such as a debugger left behind, and a pull request's text names the level when it is not strict. The user's global config may also set any single limit, which applies after the level. A project's config may only tighten either, and a looser value there is ignored and reported. A benchmark scores at strict with the defaults alone.

An exemption sits on the line above a function: `// somi-gate-allow <rule> reason="…" expires=YYYY-MM-DD`. It needs a reason of 20 characters or more and an expiry within 90 days. In a benchmark, an exemption the agent added counts as a violation.

The parser is tree-sitter as WebAssembly, vendored unchanged in `scripts/vendor/tree-sitter/` from the npm tarballs of web-tree-sitter 0.27.1, @vscode/tree-sitter-wasm 0.3.1 and, for Python, tree-sitter-python 0.25.0. `manifest.json` holds each file's SHA-256, and the loader refuses a file that does not match, then hands the runtime the bytes it checked. It covers JavaScript, TypeScript, TSX, C#, Python and CSS so far. C# and Python are scored by the same SoMi-CC v1 rules and limits; copied code is looked for within each language family, import coupling is checked for JavaScript and TypeScript only, and a C# suppression is caught as a comment such as `// NOSONAR`, a `#pragma warning disable`, a `[SuppressMessage]` or an `[UnconditionalSuppressMessage]`. Python is read its own way where the language differs: every `elif` and the `else` add one, `self` is not a parameter, the parameters a caller may leave out count as one, a test's parameters are not counted because pytest fills them in, and a docstring is not a line. A `# noqa` or `# type: ignore` that names its rule passes outside a benchmark. Python gets its own reading of what a change leaves behind: `breakpoint()` and a debugger call fail as `debugger`, `print()` is advised as `console`, an `except` that catches everything and does nothing fails as `swallowed-error` while passing on one named exception is advised as `empty-catch`, and a public name no other file imports, from `__all__` or else a name with no leading underscore, is advised as `unused-export`. An import nothing in its file uses is advised as `unused-import`, unless a string names it, it is marked `noqa`, or the file is a package's `__init__.py`. On eight well-kept Python projects the gate fails 13 of 159 recent commits (8.2%) and catches 780 of 800 planted problems (97.5%) ([record](../benchmarks/quality/records/calibration-2026-11-12-python.md)). A benchmark records the gate's verdict for each draw, and a draw is a strict success only if the hidden tests pass, its tests are valid and the gate passes. A C# file the grammar cannot follow because an `#if` splits a declaration or an expression is also parsed as the build that keeps the first branch of each conditional, with the other branches blanked so every line stays where it was (`scripts/lib/quality/csharp-preprocess.mjs`). That build is used when it leaves fewer lines unread, and the branches it leaves out count as unread, so a change inside one is still reported as not analyzed.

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

| Role | Tier |
|---|---|
| The conversation, work the user calls sensitive, and fixes after a security signal | `main`, medium by default |
| Code work | medium, in the conversation or in the staged build, and one tier up when its checks fail |
| Finding files and running checks | low |
| Real issues, planning | medium |
| Design, security review | high |
| Code review | medium |

`somi setup` writes the session's agent to the user's own agent folder, with the model for `tiers.main`, for a user who wants the conversation on a tier other than the session's. Shared files stay free of model names. On Claude Code a live check showed that model holding across follow-ups, with the conversation kept. Copilot CLI documents the same and it has not been confirmed live, because the account used for checks serves Auto only.

The `apply-tier` hook sets a SoMi worker's or reviewer's model from its name, so it needs no state and a tier does not depend on an agent remembering it. It rewrites and never denies, because a denied agent on some hosts does the work inline. On Claude Code it also keeps those agents in the foreground, because one in the background cannot ask for a permission, so a reviewer's diff command is denied and it reviews blind.

What each host does with these:

| Mechanism | Claude Code | Copilot CLI | VS Code |
|---|---|---|---|
| Session agent's `model` | Holds across follow-ups, and `--model` overrides it | Documented to outrank `--model` | The agent dropdown applies it |
| Worker above the main model | Runs | Runs, unless the session is on Auto | Refused, and the subagent does not run |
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

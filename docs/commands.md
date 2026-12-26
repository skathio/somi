# Commands

SoMi has nine commands. You rarely need them: plain words to SoMi's agent are routed the same way. Each command is a file in the plugin's `commands/` folder, and most of them hand what you typed to `somi_route` with a hint, then follow what it returns. You stay in the conversation, and the agent can read, ask and answer throughout.

On Claude Code each one also answers to its namespaced name, such as `/somi:somi-review`. On Copilot CLI, type the plain name only: `/somi-deliver`, not the namespaced one. See [Hosts](hosts.md#command-names).

| Command | Arguments | What it does |
|---|---|---|
| `/somi` | What you want, a ticket, or a command such as `doctor` | Routes anything, the way the agent does with plain words, or runs one of SoMi's own commands |
| `/somi-brief` | The feature or improvement | Prepares a brief ready to hand off, and builds nothing |
| `/somi-deliver` | The work, or a ticket; nothing to build the open brief | Runs the work as SoMi's staged workflow. Only you can start it |
| `/somi-review` | Optional: a diff or a pull request | Reviews the current changes or a named diff once |
| `/somi-quality` | Optional: `commit` or `repo` | Checks code against the quality limits: the branch by default |
| `/somi-status` | None | Shows open work, findings and decisions |
| `/somi-pause` | None | Stops the work in flight at its next safe point and saves where it stands. Only you can start it |
| `/somi-resume` | None | Picks up the work `/somi-pause` stopped. Only you can start it |
| `/somi-config` | None | Shows and changes the model and effort each tier uses, the quality limits and linting, and checks the setup |

## /somi

`/somi <anything>` routes a request or a ticket, the way SoMi's agent does with plain words. Use it from another agent, where plain prompts are not routed.

`/somi <command>` runs SoMi's own command line from the chat, so you never need the terminal. Only text that is one of the commands below and its own options counts as one: "check the login page" is a request and is routed as one. Every value must be a plain word. A command that changes your setup or SoMi's state runs only after you say yes.

| Command | Options | What it does |
|---|---|---|
| `/somi doctor` | `--host claude` or `--host copilot`, `--profile` | Checks SoMi's setup: the hooks, the sandbox, the tier models, an effort the host does not take, a linter that cannot run here, and the host. On Claude Code it reports the advisor (`advisorModel`) and suggests `/advisor` with the high-tier model when none is set. `--profile` prints the recommended sandbox settings. See [Sandbox and trust](sandbox.md) |
| `/somi check` | `--full` | Runs the quality gate and the project's tests on this change. `--full` checks the whole branch and runs the full suite |
| `/somi status` | None | Shows the open plan, decisions and findings |
| `/somi quality` | `--scope commit`, `--scope pr` or `--scope repo`; `--base` and `--head` | Scores code against the quality limits: the branch, one commit, or the whole codebase. With `--base` and `--head`, it scores what the head adds to their merge base, as for a pull request review. The agent calls `somi_quality` for it |
| `/somi review` | `--security` | Reviews the current changes, whether or not the diff calls for it. `--security` asks for the security reviewer, which then always runs on high. The agent calls `somi_review` for it |
| `/somi pr` | None | Writes the pull request text, refused while a needed review is missing or the branch fails the quality gate. The agent calls `somi_pr` for it |
| `/somi config` | None | Shows and changes the model and effort each tier uses, the quality limits and linting |
| `/somi slot` | A step and a `plugin:component`; `--mode read` or `--mode write`, `--project`, `--list`, `--remove`, `--confirm` | Connects another plugin to a step, or lists what is connected. Asks first, except for `--list`. See [Shards](shards.md) |
| `/somi setup` | `--host claude` or `--host copilot` | Makes SoMi the session agent, on the model and effort set for its tier, by writing SoMi's agent file into your own agent folder. Asks first |
| `/somi init` | `--host copilot` | Registers the staged workflow with Copilot CLI for every project, by adding SoMi's extension to your Copilot CLI home. Asks first |
| `/somi migrate` | None | Copies open findings and decisions from SoMi 4.x records into SoMi's current state, once. Asks first |
| `/somi launch` | `claude` or `copilot` | Starts a new host session with SoMi's agent on its tier's model and effort. It does not run inside the current session: the agent gives you the command to run in a terminal. See [Getting started](getting-started.md#start-on-your-tiers-model-with-somi-launch) |
| `/somi help` | None | Lists these commands |

### somi linters

The quality gate lints the code it scores, with ESLint, Ruff, clang-tidy or Roslynator ([Configuration](configuration.md#linters)). Three commands of SoMi's own command line go with that. You seldom type them: when a turn changed C++ and clang-tidy is missing, the agent asks once a session whether to download it, and `somi setup` asks the same in a repository with C++. It runs the command for your answer. In CI nothing asks, so make `somi linters install` a step there. You can also ask `/somi-config`:

- **`somi linters`** prints each linter's version, where it comes from and whether it can run here, with why when it cannot.
- **`somi linters install`** downloads clang-tidy, the C++ linter, for your platform from the address pinned in SoMi, checks its SHA-256 before unpacking it, and stores it in your SoMi data folder (`~/.local/share/somi`, or `$XDG_DATA_HOME/somi`, or `%LOCALAPPDATA%\somi` on Windows). A wrong hash, a failed download or a platform with no build exits 1, says why and leaves nothing behind. Run again when it is installed, it changes nothing and exits 0.
- **`somi linters decline`** records in the same folder that you do not want clang-tidy, so no project offers it again. The gate still warns that C++ is not linted. An install takes it back.

Any other argument exits 1 and prints the usage. The other linters ship with SoMi and need no install; C# also needs a .NET SDK, 8 or later.

### somi run and somi steps

Two commands serve the staged workflow, and you seldom type them:

- **`somi run -- '<command>' '<command>'`** runs each shell command from the repository root, one after another and past a failure, and prints each exit code, with the end of the output where one failed. A check of a staged run calls it. It runs whatever it is given, with your rights, so do not put it on a list of commands your host allows without asking.
- **`somi steps <run id>`** prints the time and tokens each step of a staged run took, from the record Claude Code keeps of the run.

## /somi-brief

`/somi-brief <the feature or improvement>` prepares work as a brief before anyone builds it. It calls `somi_route` with the hint `brief`. The agent reads the code, asks you what it cannot settle, and saves the brief once you approve it. The brief recommends `/somi-deliver` for medium and large work, and plain SoMi for a small change. Only you can start it: the model does not call it on its own. See [Workflows](workflows.md#preparing-work-with-somi-brief).

## /somi-deliver

`/somi-deliver <the work, or a ticket>` runs the work as SoMi's staged workflow: a plan of milestones, and for each one tests written from the request, a build that makes them pass and a check, then a review, at most one fix and a final check, each step on its tier, through to the end. It calls `somi_route` with `staged` true. With no text after it, it builds the brief `/somi-brief` saved. Only you can start it. On Copilot it needs `/experimental`. See [Workflows](workflows.md#running-work-in-stages-with-somi-deliver).

## /somi-review

`/somi-review [diff or PR]` reviews the current changes, or the diff or pull request you name, once, whether or not the diff calls for a review. It calls `somi_route` with the hint `review`.

## /somi-quality

`/somi-quality [commit | repo]` checks code against SoMi's quality limits, and lints it. It reads JavaScript, TypeScript, Python, C#, C++ and stylesheets. With nothing after it, it checks the whole branch since it left the main branch, which is what goes into a pull request. `commit` scores what a commit adds to the last one. `repo` reports on the whole codebase as it stands, for a cleanup or a refactor. The agent tells you what it found, worst first. If you ask for fixes, it refactors the code until it passes with the tests still green, and it never adds a `somi-gate-allow` exemption to get past it. See [Configuration](configuration.md#quality-limits).

## /somi-status

`/somi-status` shows the open plan or brief, decisions and findings. It calls `somi_route` with the hint `status`. Only you can start it.

## /somi-pause

`/somi-pause` stops the work in flight at its next safe point and saves where it stands, so you can close the session and pick up later. It calls `somi_route` with the hint `pause`. A plugin cannot freeze an agent part way through its work, so nothing is cut off: a running `/somi-deliver` finishes the milestone it is building and returns a checkpoint, the agent starts no new work, and each agent it started finishes its piece. The agent then saves the checkpoint and a note on what is done, what stopped part way and what comes next. Only you can start it. See [Workflows](workflows.md#pausing-and-resuming-work).

## /somi-resume

`/somi-resume` picks up the work `/somi-pause` stopped. It calls `somi_route` with the hint `resume`. Reopen the same session first (`claude --resume`, or `copilot --resume`), or start a new one in the same project: the note and the checkpoint are on disk. A paused `/somi-deliver` starts again at its next milestone, without planning again. Only you can start it. Both host CLIs have a built-in `/resume` that reopens a session; this one is SoMi's.

## /somi-config

`/somi-config` shows and changes the model and effort each tier uses and the quality limits, and checks the setup. It also shows the lint state: whether linting is on, the folders whose projects' own lint config is trusted, and which linters can run. It calls `somi_route` with the hint `config`. Ask it in plain words, for example "put the low tier on a cheaper model", "run the high tier at xhigh effort" or "connect jira:fetch-ticket to work-item.start". Before the agent writes a limit looser than the current one, it asks you. See [Configuration](configuration.md).

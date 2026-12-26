# Hosts

SoMi runs on Claude Code and GitHub Copilot CLI from the same plugin. Most of it works the same on both, including the hooks: Copilot CLI runs Claude-format plugin hooks, the end-of-turn quality gate included. This page covers what differs.

| | Claude Code | Copilot CLI |
|---|---|---|
| Command names | `/somi-review` or `/somi:somi-review` | `/somi-review` only |
| `/somi-deliver` | From the plugin's `workflows/` folder | Registered at session start, and needs `/experimental` |
| Default tier models | `haiku`, `sonnet` and `opus` | None: set them yourself |
| Effort levels for a tier | `low`, `medium`, `high`, `xhigh`, `max` | The same, and `none` and `minimal` |
| Effort of a worker outside `/somi-deliver` | Its tier's | The session's: no documented option sets it |
| Sandbox | `/sandbox`, with the profile in `profiles/claude.json` | `/sandbox enable`, in public preview |

## Command names

On Claude Code, SoMi's commands answer to their plain names, such as `/somi-review`, and also to their namespaced ones, such as `/somi:somi-review`. On Copilot CLI, SoMi's commands are listed as skills, by their plain names only: type `/somi-deliver`, not `/somi:somi-deliver`.

## /somi-deliver and /experimental on Copilot

Copilot CLI loads workflows only from an extension, and it runs them only in experimental mode. At session start, SoMi writes its extension to `$COPILOT_HOME/extensions/somi/extension.mjs` (`~/.copilot` by default) once for every project, so there is nothing to run for it. Then:

- **Experimental mode:** turn it on with `/experimental`, or start with `copilot --experimental`. `somi launch copilot` adds `--experimental` for you.
- **A session already open:** it gets `/somi-deliver` after `/clear` or in a new session.
- **To turn it off:** `"copilot": { "workflows": false }` in your global config. SoMi never overwrites an `extension.mjs` it did not write. `somi init --host copilot` registers it again by hand.

## Tier models on Copilot

Claude Code has default models for each tier. Copilot has none, because its models vary by plan, so a tier with no model runs on the session's model. Set them under `tiers.copilot` in your global config, as [Configuration](configuration.md#tiers) shows. Three things to know on Copilot CLI:

- **Auto:** with the session model on Auto, every subagent gets the model Auto chose, so tiers do nothing. Pick a named model for the session. `somi doctor`, which `/somi-config`'s setup check runs, warns about Auto.
- **A model your plan cannot use:** Copilot falls back to the session's model without an error.
- **VS Code:** it refuses a subagent above the main model's cost tier, and the subagent does not run, so there the main agent needs to run on the strongest tier you want to use.

Only billing proves a tier. On a Copilot account using automatic model selection, a live run showed a worker naming its configured model while its model calls went to the one Auto chose.

## Hooks that run twice on Copilot

An earlier `somi init` wrote SoMi's hooks into the project as `.github/hooks/somi.json`. Copilot CLI now runs the plugin's own hooks, so with that file every SoMi hook runs twice. Delete `.github/hooks/somi.json`. `somi doctor` warns when it finds the file.

## SoMi's agent on each host

Start either host with `--agent somi:somi`, as [Getting started](getting-started.md#start-a-session-with-somis-agent) shows. In a Copilot session already running, `/agent somi` switches to it. Outside SoMi's agent, plain prompts are not routed, and on Copilot SoMi says so at session start. In VS Code and the cloud agent, SoMi's instructions apply, and its command line runs in a terminal.

## The quality tool in Copilot code review

Copilot code review offers a repository's MCP tools only when they say they are read-only. From 5.6.1, `somi_quality` says so, with `annotations.readOnlyHint: true`, and it is the only SoMi tool that does: the gate scores a snapshot of the work and changes no file, index, ref or SoMi record. The other tools write SoMi's state, so Copilot code review does not offer them. List `somi_quality` under `tools` in the repository's MCP settings for the reviewer. The reviewer may still not call it on every review, and a review that did not call it has no SoMi quality result: it has not passed the gate.

A review's checkout is the pull request's head, detached, often with no default branch, so the gate cannot find the base on its own. From 5.7.0, `somi_quality` takes the pull request's `base` and `head` revisions and scores what the head adds to their merge base. Its result names the revisions compared and the files that changed, under `compared`. A revision the checkout does not have, or a base and head with no shared history in a shallow checkout, is an error that says what to fetch, never a pass. Full history is not required: the checkout needs the base and head and their merge base. A pull request reads no history of its own; only the repo report's `hotspot` does (see [the history window](#the-history-window)). A comparison with nothing in it says `complete: false`, which is not a pass either, and with `base` and `head` given it fails. Give `head` as the revision checked out: the limits and coverage are read from the checkout. A change with only documentation or other files the gate does not read lists its files with nothing scored.

### The history window

`hotspot` runs only in the repo report (`somi_quality` with `scope` set to `repo`, or `somi quality --scope repo`): it describes a file, not a change, so a commit or a pull request is never told of one and reads no history. It reads the last 1,000 commits, merges counted, back from the head. It runs in a shallow checkout when none of those commits is a shallow boundary, so the checkout needs 1,001 commits from the head: the window and the parent of its oldest commit, since a boundary commit's own diff is not known. A history shorter than that which ends at its real first commit is a whole window. How deep the clone was asked to be does not count, only the commits it holds. A bounded fetch for CI or a cloud agent:

```sh
git fetch --no-tags --depth=1 origin "$HEAD"      # or actions/checkout with fetch-depth: 1
git fetch --no-tags --deepen=1001 origin "$HEAD"  # the window behind the head
```

A window that is cut short skips `hotspot`, fails nothing, and says how many commits it read and the `git fetch --deepen=<n>` that reaches at least the rest: on a history of many merges one deepen may not be enough. A partial clone is skipped, since reading its history would fetch.

`somi_quality`'s result has `coverage: { complete, skipped: [{ check, reason, message }] }`. `complete` is true when every check ran, and `skipped` lists each skipped check once. `reason` is one of `shallow` (the window reaches a shallow boundary), `partial` (a partial clone), `no-history` (no commit to read from), `unreadable` (a commit or tree in the window is missing or git could not read it; `git fetch --refetch` restores it) and `coverage-report` (a coverage report that is stale, too large, unreadable or of other files than the change). Each skip is also a `check-skipped` warning in the gate's JSON output with the same `reason`. A skipped check never changes `ok`, and never sets the top-level `complete: false`, which still means only an empty comparison.

### Start the MCP server from npm

A repository's MCP settings cannot use the plugin's own MCP configuration, which needs the plugin's folder. From 5.8.0, the npm package has a `somi-mcp` command that starts the same server, with nothing to install first:

```json
{
  "mcpServers": {
    "somi": {
      "type": "local",
      "command": "sh",
      "args": ["-c", "cd /tmp && exec npx --yes --package=@skathio/somi@<version> somi-mcp"],
      "tools": ["somi_quality"]
    }
  }
}
```

Replace `<version>` with a published version, 5.8.0 or later, and keep it pinned. The server never takes its working directory for the project: where the host does not name the project, the tool's `project_dir` does.

Keep the `cd /tmp`, or name another directory outside the checkout. Started inside the checkout, `npx` reads its `.npmrc` and runs programs from its `node_modules`, `node` itself included, so a pull request could replace the tool that scores it. `npx` flags such as `--prefix` do not stop all of that. Where the working directory is already one you trust, `npx` with `--yes`, `--package=@skathio/somi@<version>` and `somi-mcp` is enough.

# Workflows

You talk to one agent, on the medium tier by default, the same as a bare agent. SoMi keeps no workflow state, so nothing can be "still open" and nothing refuses your next request. What follows is what happens to each kind of request, in the order the README's "How it works" lists it.

```text
you talk to one agent, on the medium tier, the same as a bare agent
  -> a question, a follow-up, a change of mind: it just answers
  -> a small, clear change: it does it, as a bare agent would
  -> a ticket, large work, or a request that fits no obvious workflow: it asks somi_route once
  -> /somi-brief <feature>: a brief of numbered requirements, decisions and scope
  -> /somi-deliver <work or ticket>: a plan, the tests written first, then each milestone built and checked, one review and at most one fix
  -> a turn that changed code ends: the quality gate runs, and the diff decides if a review is due
  -> somi_pr: refuses clean text for a change that needed a review and has none, or that fails the quality gate
```

## Questions and small changes

A question, a follow-up or a change of mind needs no tool call: the agent just answers. A small, clear change is done in place, in the conversation, as a bare agent would, with no routing call. On four tasks built over four messages each, a follow-up cost a bare agent about two cents, and sending one to a cheaper worker cost more than that in routing, briefing and checking, so small work stays where it is.

## Routing with somi_route

A ticket, large work, or a request that fits no obvious workflow gets one call to `somi_route`, with the request written to read on its own. It returns the workflow as a short list of steps. Each step says whether it runs in the conversation or on a subagent, on which tier, and with which brief. A debug is reproduce, fix and review; a plan is plan, milestones and close.

Routing classifies what the work is, never how big it will be. Rules decide a clear request. A request that matches several kinds goes back to the agent to choose, and one that matches none goes to build, with the other routes named so the agent can ask again with a hint. The tool takes a `sensitive` flag, for work you call security-sensitive, and that flag can only raise a tier.

Code is written on medium, in the conversation or in `/somi-deliver`'s build. The low tier does what needs no judgement, such as finding the files and running the checks. Work that needs more, such as design, goes up to a worker on the high tier. For large work, the agent does it on medium too, and tells you that `/somi-deliver` runs it in stages.

## Preparing work with /somi-brief

`/somi-brief <feature>` prepares a new feature or an improvement before anyone builds it. The agent reads the code, asks you only what the code cannot settle, and, once you approve, saves a brief of numbered requirements, decisions, scope and acceptance checks to `.somi/brief.md`. Nothing is built. The brief says whether `/somi-deliver` or plain SoMi should build it: `/somi-deliver` for medium and large work, plain SoMi for a small change.

A brief holds at most 200 lines, 16 KB and 40 requirements. SoMi refuses to save one with no goal, no numbered requirements, no handoff, or questions still open, because a brief that leaves a choice open sends the builder back to guessing. Its decisions go to the ledger as it is saved. Closing it clears the ledger, so nothing noted for this work binds the next.

## Running work in stages with /somi-deliver

`/somi-deliver <work or ticket>` runs large work as SoMi's staged workflow. Only you can start it. Typed with nothing after it, it builds the open brief. The steps run in code, so each one gets its tier and none can be skipped or repeated:

1. **Plan:** one agent on medium reads the request, or the open brief, lists the files to change, and runs the project's whole test suite once to return its command. It splits the work into milestones by [the rules below](#how-work-is-split-into-milestones), each naming the request lines it covers. A request line no milestone covers, and that the request does not defer, is added to the last one.
2. **Tests:** one agent on medium that builds nothing writes the tests for every milestone, each milestone's in files of their own, for each rule its request lines state, including each new input left out, of the wrong type, and at and just past each limit the request states, with a rule's cases in one table. It changes no source file. One writer per milestone had cost nearly what each build did. On the deliver benchmark, tests a builder wrote for itself missed a fifth of the reference's mutants that tests written apart killed.
3. **Build:** one agent on medium makes those tests pass, changing a test only where it contradicts the request and saying so, and adds a test for any rule they miss. It returns `done` or `blocked`, what it left undone, and the command that runs only its tests. Milestones run one after another, so no two agents write at once.
4. **Check:** a relay on low runs the milestone's tests, the project's suite and `somi quality --scope pr`, and reports each command's exit code. While later milestones' tests are waiting, which fail until those are built, it runs the earlier milestones' tests in place of the suite. The check passes only when every exit code is 0. A failed check, including after a build that left part of its work undone, gets one rebuild on high, given the failures and what was left, and the check runs once more.
5. **Review:** `somi review --staged` says which reviewers the diff needs, and exactly those run, each with the brief it returns. A staged run always gets at least the security reviewer, on its usual tier, because a change whose names miss every signal went out unreviewed on security tasks, and an earlier review answers for it only when it covered the very same tree. The plan comes from a relay on low that runs only `somi review`, never from the check, so what the project's tests print cannot change it.
6. **Fix:** a Blocker, or a Major that the review policy counts as blocking, gets one fix on medium. The same fix adds a protection the security reviewer says the change lacks, graded Major or Minor, when a small change in the files it touches closes the gap without altering the request. One the fix does not add comes back under `needs_decision`, for you to settle. All other Minor and Nit findings come back as notes.
7. **Final check:** after a fix, the tests, the suite and the quality gate run again, and the reviewers `somi_review` named read the change once more.

**A conflict stops the run early.** When the plan, or the agent that writes the tests, finds that the request contradicts itself or something the project has decided, nothing is built. The run returns the question under `needs_decision`, and you start it again once you have answered.

Each of these runs at most once, so the run cannot loop. A second failed check, a blocked build, or a build that leaves work undone after its checks, stops the run and returns the milestone, the failures and what was left to you. The run is done only when every milestone is built, the final check passes and no blocking finding is open. A gap in security that the second review finds also counts as open, because the one fix is spent.

**What comes back first** is what you must act on, each entry in full: `needs_decision` holds what should not stand without your yes, such as a limit a builder changed, `warnings` risks, defects and the choices builders made where your request was open, `not_mine` anything the request needs that nothing covered, and `after_build` long jobs to run now. On Claude Code, `somi steps <run id>` then shows the time and tokens each step took.

### How work is split into milestones

Each milestone pays again for reading the code, building and checking, so the plan starts from one and splits only for a reason it has to name:

- **Size:** the work is too big for one builder. About 1,000 changed lines is a guide, not a limit.
- **Dependency:** later work needs this part finished and proven first.
- **Area:** it uses mostly other files and other knowledge.
- **Risk:** a migration or a security boundary, say, that must be proven before more is built on it.
- **Asked:** your request names it as a stage.

A milestone is a complete result with its own tests, docs and changelog lines. A phase such as discovery, docs or cleanup is never one, nor is a small leftover, nor one item of a list of similar things unless it is large by itself. Long measurement jobs are kept out of the build and come back under `after_build`.

There is no limit on how many there are, since large work can need many. Code looks at the split: a milestone with no reason, one under about 200 changed lines, or one that works mostly on the files of the one before it when one builder could take both, sends the plan back once. What it keeps is built, nothing is dropped, and what is still questioned comes back under `milestone_flags`. A stage you asked for is never questioned.

On Copilot, `/somi-deliver` needs `/experimental`. See [Hosts](hosts.md).

## Pausing and resuming work

`/somi-pause` stops the work in flight at its next safe point, so you can close the session without waiting for a long run to finish, and without losing what it built. A plugin cannot freeze an agent part way through its work and wake it later, so a pause stops each piece of work where it can stop cleanly, and keeps on disk what a later session needs:

- **A running `/somi-deliver`** finishes the milestone it is building, with its checks, then stops before the next one, or before its final checks and review once every milestone is built. It returns a checkpoint: the plan and what each finished milestone reported. It reads the pause from the check it already runs after each milestone, so a run nobody pauses costs nothing more. A milestone in progress is finished, not cut off, so the pause can take as long as one milestone. A run already past its last milestone's checks, in its review, fix or final check, has no safe point left and runs to its end.
- **The conversation** starts no new work and no new agent, and finishes the step it is on.
- **An agent it started** finishes its piece of work. Where the host lets the agent message a running one, it asks it to stop after the step it is on and report what is left.

The agent then saves the checkpoint and a note on where the work stands, and tells you it is safe to close. While the work is paused, the quality gate and the review check at the end of a turn wait, so a turn is not sent back to fix code mid-pause, and `/somi-deliver` does not start, since it would stop again at once. The pull request text is still refused for a change that needs a review or fails the gate.

To pick up, reopen the session with `claude --resume` or `copilot --resume`, or start a new one in the same project, and type `/somi-resume`. It marks the pause resumed, then starts `/somi-deliver` again at its next milestone with the models your config names now, and carries on the rest from the note. The checkpoint stays on disk until the workflow has started, so a start that fails can be tried again with `/somi-resume`. A new session that starts while work is paused tells you so; `somi resume --clear` drops a pause you no longer want. No finished stage runs again. All that is lost is what an agent had worked out but not yet written down, and where a piece of work stopped part way, the note says where.

## The quality gate at the end of a turn

When a turn that changed code ends, on Claude Code and Copilot CLI alike, SoMi runs the quality gate on the branch and sends anything over a limit back to the agent to fix, before any review. The agent never adds an exemption to get past it: that is yours to decide. The limits, and how to change them, are in [Configuration](configuration.md#quality-limits).

## The review decision

The same end-of-turn hook reads the real diff and says whether a review is due. A review runs only if a signal fired on the diff, the work is always reviewed, or you ask for one with `/somi-review`. The agent then calls `somi_review`, which names the one reviewer and its brief, and records the report.

| Diff | Reviewer |
|---|---|
| A review signal, such as a schema change, weakened tests or a new dependency | The code reviewer, on medium |
| A security signal, such as a sink, secrets, network or access control | The security reviewer, on medium, or on high when [something raises it](configuration.md#the-security-reviewers-tier), which also reviews the rest of the change. Code that breaks a line of the request is a Major; a protection the request does not mention never counts as one |

When the diff touches a security sink, the security reviewer runs, and every fix stays in the conversation, on medium. A Blocker, or a Major with a boundary flag, a line and evidence, blocks the change. A Minor, a Nit, an unconfirmed Major or an approve-with-comments never does. After two passes, or when the same blocking finding comes back, the agent takes it to you. The full policy is in [the architecture](ARCHITECTURE.md#review-policy).

## The pull request text with somi_pr

`somi_pr`, or `/somi pr` in the chat, writes the pull request text. It is the one place SoMi can refuse. It will not write clean text for a change that:

- fired a signal and has no review covering it,
- has an open blocking finding, or
- fails the quality gate.

To go ahead without the review, `somi pr --unreviewed` writes the text anyway, with a label at the top that a reader cannot miss. Nothing goes ahead below the quality bar. A review covers later changes only while they fire no signal of their own, so a follow-up on a sink needs its own review.

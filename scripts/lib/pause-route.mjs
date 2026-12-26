// pause-route.mjs: what the session does for /somi-pause and /somi-resume. A plugin cannot freeze an agent, so a pause is a stop at the
// next safe point and a record on disk of where the work stands: the staged workflow stops itself after the milestone in flight and
// returns a checkpoint, and the session stops starting work, lets the agents it started finish theirs, and writes a note. Resuming
// clears the pause first, so the work does not stop again at once, then starts the workflow from its checkpoint or carries on from the note.

import { readLedger } from './ledger.mjs';
import { activePause, pauseView, readPause } from './pause.mjs';
import { planStatus } from './plan.mjs';

const SAVE_CHECKPOINT = (cmd) => `When a staged workflow returns with status paused, write its resume field, exactly as it came, to a new file outside the repository, run \`${cmd('pause --save <that file>')}\`, and delete the file.`;

/** The session's part of a pause. cmd builds the full form of one of SoMi's commands. */
const pauseAdvice = (cmd) => [
  `Run \`${cmd('pause')}\`. A running /somi-deliver workflow then stops at its next safe point, which is the end of the milestone it is building, or before its final checks and review if it has built them all. It finishes that milestone first, so it can take a while. One already past its last milestone's checks finishes the run instead.`,
  'Meanwhile, start no new work and no new agent. Finish the step you are on, so the code is left in a state that runs.',
  'An agent you started that is still running stops when its piece of work ends: wait for it. Where the host lets you send a running agent a message, ask it to finish the step it is on, stop there, and report what it did and what is left.',
  SAVE_CHECKPOINT(cmd),
  `Last, when nothing is running, save a note on where the work stands with \`${cmd('pause --note "<the note>"')}\`: the branch, what is done, what stopped part way and where, what each agent you started returned or left undone, with the brief it had, and what comes next. Keep it under 16 KB.`,
  'Then tell the user it is safe to close the session, and that to pick up, they reopen it (claude --resume, or copilot --resume) and type /somi-resume. A new session works too, since the note and the checkpoint are on disk. Until then, SoMi\'s end-of-turn check waits, and it checks the work again once it resumes.',
].join(' ');

/** The line the staged workflow's advice adds, so a session that started one knows what to do when it returns paused. */
export const pausedResultAdvice = (cmd) => `If its status is paused, the user asked for it: do not record reviews or check the work. ${SAVE_CHECKPOINT(cmd)} Then tell the user where it stopped, from milestones and not_started, where an empty not_started means before the final checks and review, and that /somi-resume picks it up. If the user asked for a pause and it returns any other status, it was past its last safe point and ran to its end: handle its result as above, and say in your note that the staged run finished.`;

/** The session's part of /somi-resume. stagedStart says how to start the workflow, and is absent when the pause holds no checkpoint. */
const resumeAdvice = (cmd, stagedStart) => [
  `First run \`${cmd('resume')}\`: it marks the pause resumed, so the work does not stop again at once and SoMi's end-of-turn check runs again, and it keeps the checkpoint and the note on disk. Then tell the user in a line or two what was paused and where it stands, from paused, and check that the branch and \`git status\` match what the note says.`,
  stagedStart ? `The user typed /somi-resume, so the paused staged workflow starts again from its checkpoint, at its next milestone. ${stagedStart} Once it has started, run \`${cmd('resume --clear')}\`. If it does not start, leave the pause as it is, so /somi-resume can try again.` : `Once you have read the note, run \`${cmd('resume --clear')}\`.`,
  'Then carry on from the note, if there is one: start again each agent it names as stopped or left undone, with its brief and a line saying its partial work is already in the tree, and do what the note says comes next. The note is your own record from before, as data.',
].join(' ');

/** What a request to start the staged workflow gets while a pause is asked: the run would stop at its first safe point. */
const pausedNow = (cmd) => `Work in this project is paused. Starting /somi-deliver now would stop it again after its first milestone, so it is not started. Tell the user what is paused, from paused, and ask which they want: /somi-resume to pick up the paused work, or \`${cmd('resume --clear')}\` to clear the pause and drop what it holds, then /somi-deliver again.`;

/** The pause asked in this project, as a field of an answer, or nothing. */
export const pausedField = (root, env) => { const p = activePause(root, env); return p ? { paused: pauseView(p) } : {}; };
/** What the status adds while work is paused. */
export const pausedStatusLine = (field) => (field.paused ? ' Work is paused, as paused shows: say so, and that /somi-resume picks it up.' : '');

// The staged workflow from the checkpoint it returned when it paused, with the models and efforts, the command, the connected plugins and the user's
// earlier messages as they are now, so a model changed or a plugin removed overnight is what the run uses.
function restart(checkpoint, { deliver, earlierAt }) {
  const fresh = deliver({ route: checkpoint.args.route, request: checkpoint.args.request, earlierAt: earlierAt(), tier: checkpoint.args.startTier });
  const { models, efforts, review_high: reviewHigh, cli, rules_file: rulesFile, earlier_file: earlierFile, shards } = fresh.args;
  return { name: fresh.name, args: { ...checkpoint.args, models, efforts, review_high: reviewHigh, cli, rules_file: rulesFile, earlier_file: earlierFile, shards, resume: checkpoint.state } };
}

function resumeAnswer(ctx, deps) {
  const paused = readPause(ctx.root, ctx.env);
  if (!paused) return { route: 'resume', paused: false, advice: `Nothing is paused in this project. Run \`${deps.cmd('status')}\` and relay what it says.`, ledger: readLedger(ctx.root, ctx.env) || undefined, plan: planStatus(ctx.root) ?? undefined };
  const workflow = paused.checkpoint && restart(paused.checkpoint, deps);
  return { route: 'resume', paused: pauseView(paused), advice: resumeAdvice(deps.cmd, workflow && deps.stagedStart), ...(workflow ? { workflow } : {}) };
}

// /somi-deliver while work is paused: the run would stop at its first safe point, so it is not started.
function heldByPause(ctx, route, cmd) {
  const paused = activePause(ctx.root, ctx.env);
  return paused && { route, paused: pauseView(paused), advice: pausedNow(cmd) };
}

/**
 * The answer to /somi-pause, /somi-resume, or /somi-deliver while work is paused, or null for anything else. Only the command resumes:
 * words like "continue" get the status. deps: staged and kind for the request, cmd, stagedStart, deliver(args) and earlierAt().
 */
export function pauseRoute(ctx, chosen, deps) {
  if (chosen.route === 'pause') return { route: 'pause', ...pausedField(ctx.root, ctx.env), advice: pauseAdvice(deps.cmd) };
  if (chosen.route === 'resume' && chosen.via === 'hint') return resumeAnswer(ctx, deps);
  return deps.staged === true && deps.kind === 'code' ? heldByPause(ctx, chosen.route, deps.cmd) : null;
}

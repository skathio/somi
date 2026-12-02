// pause.mjs: a pause the user asks for, so work in flight stops at a safe point and picks up later. A plugin cannot keep an agent's
// reasoning, so a pause keeps what is on disk: the tree itself, a note the session writes about where the work stands, and for
// /somi-deliver a checkpoint of its plan and the milestones it finished, so a resumed run starts at the next one instead of again.
// While a pause is asked, the staged workflow stops at its next safe point, and `somi pause --status` exits PAUSED_EXIT so it can tell.
// Resuming marks the pause resumed and keeps what it holds, so a start that fails can be tried again; the session clears it once the
// work is running again.

import fs from 'node:fs';
import { StateError, readStateFile, statePaths, writeStateFile } from './state.mjs';

export const PAUSED_EXIT = 3;
export const MAX_NOTE = 16 * 1024;
export const MAX_CHECKPOINT = 256 * 1024;
const MAX_MILESTONES = 8;

const pauseFile = (root, env) => statePaths(root, env).pause;
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

const parsed = (text) => { try { return JSON.parse(text); } catch { return null; } };
// When the pause was asked, as SoMi writes it. Anything else is not a pause SoMi wrote, and its text would reach the session.
const WHEN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

/**
 * The pause in this project, resumed or not, or null when there is none. A file that does not parse as one, or is reached through a link,
 * is no pause, and a checkpoint that is not one is left out.
 */
export function readPause(root, env = process.env) {
  const { checkpoint, ...value } = Object(parsed(readStateFile(root, pauseFile(root, env), env)));
  if (!WHEN.test(value.asked_at)) return null;
  return checkpointProblem(checkpoint) ? value : { ...value, checkpoint };
}

/** The pause asked in this project and not yet resumed, or null. */
export const activePause = (root, env = process.env) => { const pause = readPause(root, env); return pause?.resumed_at ? null : pause; };

const writePause = (root, value, env) => { writeStateFile(root, pauseFile(root, env), `${JSON.stringify(value, null, 2)}\n`, env); return value; };

/** Asks for a pause, keeping a note or checkpoint an earlier ask saved, but not one already resumed, and returns it. */
export function askPause(root, { env = process.env, now = () => new Date().toISOString() } = {}) {
  return writePause(root, { ...activePause(root, env), asked_at: now() }, env);
}

/** Marks the pause resumed, keeping what it holds until clearPause, and returns it, or null when nothing was paused. */
export function resumePause(root, { env = process.env, now = () => new Date().toISOString() } = {}) {
  const pause = readPause(root, env);
  return pause && writePause(root, { ...pause, resumed_at: pause.resumed_at ?? now() }, env);
}

function asked(root, env, what) {
  const pause = activePause(root, env);
  if (!pause) throw new StateError(`no pause is asked, so there is nowhere to save the ${what}: run \`somi pause\` first`);
  return pause;
}

/** Saves the session's note on where the work stands. */
export function saveNote(root, text, { env = process.env } = {}) {
  const note = String(text ?? '').trim();
  if (note === '') throw new StateError('the note is empty');
  if (Buffer.byteLength(note) > MAX_NOTE) throw new StateError(`the note is over ${MAX_NOTE / 1024} KB`);
  return writePause(root, { ...asked(root, env, 'note'), note }, env);
}

const hasShape = (v) => isObject(v) && isObject(v.args) && isObject(v.state);
const isMilestone = (m) => isObject(m) && typeof m.title === 'string' && typeof m.scope === 'string';
// Each rule a checkpoint keeps, in order, with what is wrong when it does not. A later rule reads only what an earlier one has checked.
const CHECKPOINT_RULES = [
  (v) => [hasShape(v), 'a checkpoint is an object with args and state'],
  (v) => [typeof v.args.request === 'string' && v.args.request.trim() !== '', 'the checkpoint names no request'],
  (v) => [Array.isArray(v.state.milestones) && v.state.milestones.length >= 1 && v.state.milestones.length <= MAX_MILESTONES, `the checkpoint has from 1 to ${MAX_MILESTONES} milestones`],
  (v) => [v.state.milestones.every(isMilestone), 'each milestone has a title and a scope'],
  (v) => [Number.isInteger(v.state.next) && v.state.next >= 0 && v.state.next <= v.state.milestones.length, 'the checkpoint\'s next milestone is not one of its milestones'],
  (v) => [Array.isArray(v.state.done) && v.state.done.length === v.state.next, 'the checkpoint lists one finished milestone before each it skips'],
];

/** Why a value is not a checkpoint the staged workflow returned, or null when it is one. */
export function checkpointProblem(value) {
  for (const rule of CHECKPOINT_RULES) {
    const [kept, problem] = rule(value);
    if (!kept) return problem;
  }
  return null;
}

/** Saves the checkpoint the staged workflow returned when it paused, from its JSON text. */
export function saveCheckpoint(root, text, { env = process.env } = {}) {
  if (Buffer.byteLength(String(text ?? '')) > MAX_CHECKPOINT) throw new StateError(`the checkpoint is over ${MAX_CHECKPOINT / 1024} KB`);
  let value;
  try { value = JSON.parse(text); } catch { throw new StateError('the checkpoint is not JSON'); }
  const problem = checkpointProblem(value);
  if (problem) throw new StateError(problem);
  return writePause(root, { ...asked(root, env, 'checkpoint'), checkpoint: value }, env);
}

// What a pause holds, without the checkpoint's whole text: the session gets that from somi_route when it resumes. A field it does not
// hold, or every field when there is no pause, is left undefined, so JSON leaves it out.
export function pauseView(pause) {
  const cp = pause?.checkpoint;
  return { asked_at: pause?.asked_at, resumed_at: pause?.resumed_at, note: pause?.note, checkpoint: cp && { request: cp.args.request.split('\n')[0].slice(0, 200), milestones: cp.state.milestones.length, next: cp.state.milestones[cp.state.next]?.title ?? 'the final checks' } };
}

/** Clears the pause and returns what it held, or null when nothing was paused. */
export function clearPause(root, env = process.env) {
  const pause = readPause(root, env);
  fs.rmSync(pauseFile(root, env), { force: true });
  return pause;
}

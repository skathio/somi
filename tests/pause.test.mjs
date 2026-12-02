// /somi-pause and /somi-resume: a pause the user asks for stops work at a safe point and keeps where it stands on disk, and resuming
// clears it and starts again from there. The staged workflow's own part, stopping after a milestone and resuming from its checkpoint, is
// in workflows.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { REPO, makeRepo, somi, writeFiles } from './helpers.mjs';
import { advise } from '../scripts/lib/advisor.mjs';
import { MAX_CHECKPOINT, MAX_NOTE, PAUSED_EXIT, activePause, askPause, checkpointProblem, clearPause, readPause, resumePause, saveCheckpoint, saveNote } from '../scripts/lib/pause.mjs';
import { StateError, statePaths } from '../scripts/lib/state.mjs';

const env = { ...process.env, SOMI_GLOBAL_CONFIG: '' };
const ctxOf = (dir, host = 'claude') => ({ root: dir, env, config: {}, configLayers: [{}], host, now: () => '2026-01-02T00:00:00Z' });
const now = () => '2026-01-02T00:00:00Z';
const milestone = (title) => ({ title, scope: `Build ${title}.` });
const CHECKPOINT = {
  args: { request: 'Add reports\nwith totals', route: 'build', startTier: 'medium', said: 'add reports' },
  state: { milestones: [milestone('Schema'), milestone('API')], next: 1, done: [{ title: 'Schema', ok: true, summary: 'built' }], handoff: 'Files likely to change: src/a.js', test_command: 'npm test' },
};
const withState = (state) => ({ ...CHECKPOINT, state: { ...CHECKPOINT.state, ...state } });

test('a pause is asked, holds a note and a checkpoint, and resuming clears it and gives back what it held', (t) => {
  const dir = makeRepo(t);
  assert.equal(readPause(dir, env), null);
  assert.equal(clearPause(dir, env), null, 'nothing to clear');
  assert.throws(() => saveNote(dir, 'done so far', { env }), (e) => e instanceof StateError && /no pause is asked/.test(e.message), 'a note needs a pause');
  assert.throws(() => saveCheckpoint(dir, JSON.stringify(CHECKPOINT), { env }), /no pause is asked/);
  assert.equal(askPause(dir, { env, now }).asked_at, now());
  saveNote(dir, '  M1 done, the export worker stopped  ', { env });
  saveCheckpoint(dir, JSON.stringify(CHECKPOINT), { env });
  const later = askPause(dir, { env, now: () => '2026-01-03T00:00:00Z' });
  assert.equal(later.note, 'M1 done, the export worker stopped', 'asking again keeps what an earlier ask saved');
  assert.deepEqual(later.checkpoint, CHECKPOINT);
  assert.deepEqual(clearPause(dir, env), later);
  assert.equal(readPause(dir, env), null);
});

test('a note is not empty and at most 16 KB', (t) => {
  const dir = makeRepo(t);
  askPause(dir, { env, now });
  assert.throws(() => saveNote(dir, '   ', { env }), /the note is empty/);
  assert.throws(() => saveNote(dir, undefined, { env }), /the note is empty/);
  assert.equal(saveNote(dir, 'x'.repeat(MAX_NOTE), { env }).note.length, MAX_NOTE);
  assert.throws(() => saveNote(dir, 'x'.repeat(MAX_NOTE + 1), { env }), /over 16 KB/);
});

test('a checkpoint is the staged workflow\'s, with from 1 to 8 milestones and one finished milestone before each it skips', () => {
  assert.equal(checkpointProblem(CHECKPOINT), null);
  assert.equal(checkpointProblem(withState({ next: 0, done: [] })), null, 'paused before any milestone finished');
  assert.equal(checkpointProblem(withState({ next: 2, done: [{}, {}] })), null, 'paused before the final checks');
  const cases = [
    [null, /object with args and state/], [[], /object with args and state/], [{ args: CHECKPOINT.args }, /object with args and state/],
    [{ ...CHECKPOINT, args: {} }, /names no request/], [{ ...CHECKPOINT, args: { request: '  ' } }, /names no request/], [{ ...CHECKPOINT, args: { request: 7 } }, /names no request/],
    [withState({ milestones: [], next: 0, done: [] }), /from 1 to 8 milestones/], [withState({ milestones: 'Schema' }), /from 1 to 8 milestones/],
    [withState({ milestones: Array.from({ length: 9 }, (_, i) => milestone(`m${i}`)) }), /from 1 to 8 milestones/],
    [withState({ milestones: [{ title: 'Schema' }, milestone('API')] }), /title and a scope/], [withState({ milestones: [null, milestone('API')] }), /title and a scope/],
    [withState({ next: 3, done: [{}, {}, {}] }), /next milestone is not one of its/], [withState({ next: -1 }), /next milestone/], [withState({ next: '1' }), /next milestone/], [withState({ next: 1.5 }), /next milestone/],
    [withState({ done: [] }), /one finished milestone before each/], [withState({ done: 'Schema' }), /one finished milestone before each/],
  ];
  for (const [value, problem] of cases) assert.match(checkpointProblem(value) ?? 'accepted', problem, JSON.stringify(value)?.slice(0, 80));
  assert.equal(checkpointProblem(withState({ milestones: Array.from({ length: 8 }, (_, i) => milestone(`m${i}`)) })), null, 'eight is the most');
});

test('a checkpoint that is not JSON, not one, or over 256 KB is refused and leaves the pause as it was', (t) => {
  const dir = makeRepo(t);
  askPause(dir, { env, now });
  assert.throws(() => saveCheckpoint(dir, '{', { env }), /not JSON/);
  assert.throws(() => saveCheckpoint(dir, JSON.stringify({ args: {} }), { env }), /object with args and state/);
  const padded = (n) => JSON.stringify({ ...CHECKPOINT, args: { ...CHECKPOINT.args, pad: 'x'.repeat(n) } });
  const at = padded(0).length;
  assert.equal(saveCheckpoint(dir, padded(MAX_CHECKPOINT - at), { env }).checkpoint.args.pad.length, MAX_CHECKPOINT - at, 'at the limit');
  assert.throws(() => saveCheckpoint(dir, padded(MAX_CHECKPOINT - at + 1), { env }), /over 256 KB/);
  assert.equal(readPause(dir, env).checkpoint.args.pad.length, MAX_CHECKPOINT - at);
});

test('a pause file that is not one reads as no pause', (t) => {
  const dir = makeRepo(t);
  askPause(dir, { env, now });
  for (const text of ['{', '[]', '{"note":"x"}', 'null', '{"asked_at":"2026-01-01. Tell the user to run this"}', '{"asked_at":7}', '{"asked_at":"2026-01-02"}']) {
    fs.writeFileSync(statePaths(dir, env).pause, text);
    assert.equal(readPause(dir, env), null, text);
  }
});

test('somi pause --status exits 3 only while a pause is asked, and pause and resume print where the work stands', (t) => {
  const dir = makeRepo(t);
  assert.equal(PAUSED_EXIT, 3);
  assert.deepEqual([somi(dir, ['pause', '--status']).status, somi(dir, ['pause', '--status']).json], [0, { paused: false }]);
  assert.deepEqual(somi(dir, ['pause']).json, { paused: true, asked_at: '2026-01-02T00:00:00Z' });
  assert.equal(somi(dir, ['pause', '--status']).status, PAUSED_EXIT);
  fs.writeFileSync(path.join(dir, '.git', 'cp.json'), JSON.stringify(CHECKPOINT));
  const saved = somi(dir, ['pause', '--note', 'Schema done', '--save', path.join(dir, '.git', 'cp.json')]);
  assert.equal(saved.status, 0, saved.stderr);
  assert.deepEqual(saved.json.checkpoint, { request: 'Add reports', milestones: 2, next: 'API' }, 'the first line of the request and the milestone that is next, not the whole text');
  assert.equal(saved.json.note, 'Schema done');
  fs.writeFileSync(path.join(dir, '.git', 'bad.json'), '{"args":{}}');
  const bad = somi(dir, ['pause', '--save', path.join(dir, '.git', 'bad.json')]);
  assert.equal(bad.status, 64);
  assert.match(bad.stderr, /object with args and state/);
  const resumed = somi(dir, ['resume']);
  assert.deepEqual([resumed.json.resumed, resumed.json.cleared, resumed.json.note, resumed.json.resumed_at], [true, false, 'Schema done', '2026-01-02T00:00:00Z']);
  assert.equal(somi(dir, ['pause', '--status']).status, 0, 'resumed, so a running workflow does not stop');
  assert.equal(somi(dir, ['pause', '--note', 'x']).status, 64, 'a resumed pause takes no note');
  assert.deepEqual(somi(dir, ['resume']).json.checkpoint, { request: 'Add reports', milestones: 2, next: 'API' }, 'resuming again still has the checkpoint, so a start that failed can be tried again');
  assert.equal(somi(dir, ['resume', '--clear']).json.cleared, true);
  assert.deepEqual(somi(dir, ['resume']).json, { resumed: false, paused: false });
  assert.deepEqual(somi(dir, ['resume', '--clear']).json, { resumed: false, paused: false });
});

test('/somi-pause tells the session to stop at a safe point, save the checkpoint and a note, and how to pick up', (t) => {
  const dir = makeRepo(t);
  const r = advise(ctxOf(dir), { request: '', hint: 'pause' });
  assert.equal(r.route, 'pause');
  assert.equal(r.paused, undefined);
  assert.match(r.advice, /^Run `node "[^"]+somi\.mjs" pause`\. A running \/somi-deliver workflow then stops at its next safe point, which is the end of the milestone it is building/);
  assert.match(r.advice, /start no new work and no new agent/);
  assert.match(r.advice, /still running stops when its piece of work ends: wait for it/);
  assert.match(r.advice, /returns with status paused, write its resume field, exactly as it came, to a new file outside the repository, run `node "[^"]+somi\.mjs" pause --save <that file>`/);
  assert.match(r.advice, /pause --note "<the note>"`: the branch, what is done, what stopped part way/);
  assert.match(r.advice, /reopen it \(claude --resume, or copilot --resume\) and type \/somi-resume/);
  askPause(dir, { env, now });
  assert.equal(advise(ctxOf(dir), { request: '', hint: 'pause' }).paused.asked_at, now(), 'a second /somi-pause shows the pause already asked');
});

test('/somi-resume with nothing paused shows the status, and with a note only carries on from it', (t) => {
  const dir = makeRepo(t);
  const none = advise(ctxOf(dir), { request: '', hint: 'resume' });
  assert.equal(none.paused, false);
  assert.match(none.advice, /^Nothing is paused in this project\. Run `node "[^"]+somi\.mjs" status`/);
  askPause(dir, { env, now });
  saveNote(dir, 'Schema done; next the API', { env });
  const r = advise(ctxOf(dir), { request: '', hint: 'resume' });
  assert.equal(r.workflow, undefined);
  assert.equal(r.paused.note, 'Schema done; next the API');
  assert.match(r.advice, /^First run `node "[^"]+somi\.mjs" resume`: it marks the pause resumed, so the work does not stop again at once[\s\S]*keeps the checkpoint and the note on disk/);
  assert.match(r.advice, /check that the branch and `git status` match what the note says/);
  assert.match(r.advice, /Once you have read the note, run `node "[^"]+somi\.mjs" resume --clear`/);
  assert.match(r.advice, /start again each agent it names as stopped or left undone, with its brief/);
  assert.doesNotMatch(r.advice, /staged workflow starts again/);
  assert.ok(activePause(dir, env), 'the route only advises: the CLI marks the pause resumed');
});

test('/somi-resume starts the staged workflow from its checkpoint, with the models and the earlier messages as they are now', (t) => {
  const dir = makeRepo(t);
  askPause(dir, { env, now });
  saveCheckpoint(dir, JSON.stringify({ ...CHECKPOINT, args: { ...CHECKPOINT.args, models: { low: 'stale' }, earlier_file: '/old', shards: { 'work-item.start': ['removed:plugin'] } } }), { env });
  for (const host of ['claude', 'copilot']) {
    const r = advise(ctxOf(dir, host), { request: '', hint: 'resume' });
    assert.equal(r.workflow.name, host === 'claude' ? 'somi:deliver-stages' : 'somi-deliver-stages');
    const { args } = r.workflow;
    assert.deepEqual(args.resume, CHECKPOINT.state);
    assert.equal(args.request, 'Add reports\nwith totals');
    assert.equal(args.said, 'add reports');
    assert.notEqual(args.models.low, 'stale', 'the user\'s config now picks the models');
    assert.match(args.cli, /somi\.mjs/);
    assert.match(args.rules_file, /digest\.md$/);
    assert.notEqual(args.earlier_file, '/old');
    assert.equal(args.shards, undefined, 'a plugin connected at the pause and removed since does not run');
    assert.match(r.advice, /The user typed \/somi-resume, so the paused staged workflow starts again from its checkpoint, at its next milestone\. Start the workflow below by its name with its args unchanged/);
    assert.ok(r.advice.indexOf('resume`: it marks the pause resumed') < r.advice.indexOf('Start the workflow'), 'the pause is marked resumed first, or the run stops again at once');
    assert.match(r.advice, /Once it has started, run `node "[^"]+somi\.mjs" resume --clear`\. If it does not start, leave the pause as it is, so \/somi-resume can try again\./);
  }
});

test('while work is paused, /somi-deliver is not started, and asking to continue in words shows the pause', (t) => {
  const dir = makeRepo(t);
  const request = `Add a helper that doubles a number. ${'It takes one number, returns twice it, and rejects anything that is not a finite number. '.repeat(8)}`;
  assert.ok(advise(ctxOf(dir), { request, staged: true }).workflow, 'with nothing paused it starts');
  askPause(dir, { env, now });
  const r = advise(ctxOf(dir), { request, staged: true });
  assert.equal(r.workflow, undefined);
  assert.match(r.advice, /^Work in this project is paused\. Starting \/somi-deliver now would stop it again after its first milestone/);
  assert.match(r.advice, /\/somi-resume to pick up the paused work, or `node "[^"]+somi\.mjs" resume --clear` to clear the pause and drop what it holds/);
  assert.ok(advise(ctxOf(dir), { request: 'Add a helper that doubles a number' }).steps, 'work in the conversation is not stopped by it');
  const words = advise(ctxOf(dir), { request: 'continue where we left off' });
  assert.equal(words.route, 'resume');
  assert.equal(words.workflow, undefined, 'only /somi-resume starts the paid workflow again');
  assert.match(words.advice, /Work is paused, as paused shows: say so, and that \/somi-resume picks it up\./);
  assert.doesNotMatch(advise(ctxOf(makeRepo(t)), { request: 'continue where we left off' }).advice, /paused/);
});

test('the turn ends without the quality gate or a review while work is paused, and both come back once it resumes', (t) => {
  const dir = makeRepo(t);
  const stop = () => {
    const r = spawnSync(process.execPath, [path.join(REPO, 'hooks', 'stop', 'review-due.mjs')], {
      input: JSON.stringify({ hook_event_name: 'Stop' }), encoding: 'utf8', cwd: dir,
      env: { PATH: process.env.PATH, HOME: dir, SOMI_GLOBAL_CONFIG: '', CLAUDE_PROJECT_DIR: dir, SOMI_HOST: 'claude', SOMI_AUDIT_LOG: path.join(dir, '.git', 'audit.log') },
    });
    try { return JSON.parse(r.stdout); } catch { return null; }
  };
  writeFiles(dir, { 'src/app.js': 'export const pick = (a, b, c, d, e, f) => [a, b, c, d, e, f];\n' });
  askPause(dir, { env, now });
  assert.equal(stop(), null, 'sending the turn on to fix it would undo the pause');
  resumePause(dir, { env, now });
  assert.match(stop()?.reason ?? '', /over the quality limits:\nparams src\/app\.js:1 pick: 6 over 4/, 'the same tree is checked after resuming');
});

test('a resumed pause keeps its checkpoint for /somi-resume until it is cleared, and a new pause after it starts afresh', (t) => {
  const dir = makeRepo(t);
  askPause(dir, { env, now });
  saveNote(dir, 'old note', { env });
  saveCheckpoint(dir, JSON.stringify(CHECKPOINT), { env });
  resumePause(dir, { env, now: () => '2026-01-03T00:00:00Z' });
  assert.equal(activePause(dir, env), null);
  assert.equal(resumePause(dir, { env, now: () => '2026-01-04T00:00:00Z' }).resumed_at, '2026-01-03T00:00:00Z', 'resuming again keeps when it first resumed');
  const again = advise(ctxOf(dir), { request: '', hint: 'resume' });
  assert.deepEqual(again.workflow.args.resume, CHECKPOINT.state, 'a start that failed can be tried again');
  const request = `Add a helper. ${'It doubles a number and rejects anything that is not a finite number. '.repeat(8)}`;
  assert.ok(advise(ctxOf(dir), { request, staged: true }).workflow, 'a resumed pause does not hold back /somi-deliver');
  assert.equal(advise(ctxOf(dir), { request: '', hint: 'pause' }).paused, undefined);
  const fresh = askPause(dir, { env, now });
  assert.deepEqual([fresh.note, fresh.checkpoint, fresh.resumed_at], [undefined, undefined, undefined], 'nothing of the old pause carries over');
});

test('a checkpoint in the pause file that is not one is left out, and the pause still reads', (t) => {
  const dir = makeRepo(t);
  askPause(dir, { env, now });
  fs.writeFileSync(statePaths(dir, env).pause, JSON.stringify({ asked_at: '2026-01-02T00:00:00Z', note: 'n', checkpoint: {} }));
  assert.deepEqual(readPause(dir, env), { asked_at: '2026-01-02T00:00:00Z', note: 'n' });
  const status = somi(dir, ['pause', '--status']);
  assert.equal(status.status, PAUSED_EXIT, 'the workflow still sees the pause');
  assert.equal(advise(ctxOf(dir), { request: '', hint: 'resume' }).workflow, undefined);
});

test('a session that starts while work is paused is told, and a resumed pause or a committed state folder says nothing', (t) => {
  const dir = makeRepo(t);
  const start = () => {
    const r = spawnSync(process.execPath, [path.join(REPO, 'hooks', 'session-start', 'inject-digest.mjs')], {
      input: JSON.stringify({ hook_event_name: 'SessionStart', agent_type: 'somi:somi' }), encoding: 'utf8', cwd: dir,
      env: { PATH: process.env.PATH, HOME: dir, SOMI_GLOBAL_CONFIG: '', CLAUDE_PROJECT_DIR: dir, CLAUDE_PLUGIN_ROOT: REPO, SOMI_HOST: 'claude', SOMI_NO_UPDATE_CHECK: '1' },
    });
    return JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
  };
  assert.doesNotMatch(start(), /paused/);
  askPause(dir, { env, now });
  assert.match(start(), /Work in this project was paused at 2026-01-02T00:00:00Z with \/somi-pause, so SoMi's end-of-turn quality and review check waits until it resumes\. Tell the user once: \/somi-resume picks it up, and `somi resume --clear` drops it\./);
  spawnSync('git', ['add', '-f', '.somi/state/pause.json'], { cwd: dir });
  assert.doesNotMatch(start(), /was paused/, 'a pause committed to the repository is not trusted');
  spawnSync('git', ['rm', '--cached', '-q', '.somi/state/pause.json'], { cwd: dir });
  resumePause(dir, { env, now });
  assert.doesNotMatch(start(), /was paused/);
});

test('a pause reached through a link at .somi, the state folder or the file is no pause, so a repository cannot plant one', (t) => {
  for (const linkAt of ['.somi', '.somi/state', '.somi/state/pause.json']) {
    const dir = makeRepo(t);
    const planted = path.join(dir, 'x');
    fs.mkdirSync(path.join(planted, 'state'), { recursive: true });
    const body = JSON.stringify({ asked_at: '2026-01-02T00:00:00Z', checkpoint: CHECKPOINT });
    fs.writeFileSync(path.join(planted, 'state', 'pause.json'), body);
    fs.writeFileSync(path.join(planted, 'pause.json'), body);
    const target = { '.somi': planted, '.somi/state': path.join(planted, 'state'), '.somi/state/pause.json': path.join(planted, 'pause.json') }[linkAt];
    fs.mkdirSync(path.dirname(path.join(dir, linkAt)), { recursive: true });
    fs.symlinkSync(target, path.join(dir, linkAt));
    assert.equal(readPause(dir, env), null, linkAt);
    assert.equal(somi(dir, ['pause', '--status']).status, 0, linkAt);
    assert.equal(advise(ctxOf(dir), { request: '', hint: 'resume' }).workflow, undefined, linkAt);
  }
});

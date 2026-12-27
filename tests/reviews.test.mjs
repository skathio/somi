// What a review needs, what it found, and the one place it can stop anything: the pull request.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, makeRepo, somi, writeFiles } from './helpers.mjs';
import { commitSubjects, headSha, snapshotTree, workBase } from '../scripts/lib/git-tree.mjs';
import { MIN_QUOTE, SAYS_UNMET, decideAfterReview, isBlocking, markRequested, parseReviews } from '../scripts/lib/policy.mjs';
import { savePrompt } from '../scripts/lib/prompt.mjs';
import { pullRequest } from '../scripts/lib/pr.mjs';
import { prGate, readReviews, recordReviews, reviewPlan } from '../scripts/lib/reviews.mjs';
import { statePaths } from '../scripts/lib/state.mjs';
import { ASKED_SECURITY_REVIEW } from '../scripts/lib/workflows.mjs';

const env = { ...process.env, SOMI_GLOBAL_CONFIG: '' };
const makeCtx = (dir, config = {}, layers = [config]) => ({ root: dir, env, config, configLayers: layers, host: 'claude', now: () => '2026-01-02T00:00:00Z' });
const SMALL = { 'src/app.js': 'export const one = 2;\n' };
const SINK = { 'src/app.js': 'import { exec } from "node:child_process";\nexport const run = (cmd) => exec(cmd);\n' };
// A start whose module already imports what SINK calls, so the change only adds the call.
const SINK_BASE = { 'src/app.js': 'import { exec } from "node:child_process";\nexport const one = 1;\n', '.gitignore': '.somi\n' };
const review = (agent, findings = [], verdict = findings.length ? 'request-changes' : 'approve') => ({ agent, verdict, tests_run: [], findings });
const clean = [review('somi-reviewer'), review('somi-security-reviewer')];
const blocker = { id: 'b1', severity: 'Blocker', file: 'src/app.js', line: 1, claim: 'It runs any command the caller sends.' };
const git = (dir, ...a) => execFileSync('git', a, { cwd: dir, stdio: 'ignore', env: { ...process.env, GIT_AUTHOR_NAME: 'f', GIT_AUTHOR_EMAIL: 'f@example.invalid', GIT_COMMITTER_NAME: 'f', GIT_COMMITTER_EMAIL: 'f@example.invalid' } });
const branch = (dir, name = 'work') => git(dir, 'checkout', '-q', '-b', name);

test('a clean small change needs no reviewer', (t) => {
  const ctx = makeCtx(makeRepo(t));
  branch(ctx.root);
  writeFiles(ctx.root, SMALL);
  const plan = reviewPlan(ctx);
  assert.equal(plan.needed, false);
  assert.deepEqual(plan.reviewers, []);
  assert.equal(prGate(ctx).ok, true);
});

test('nothing changed needs nothing, even when asked', (t) => {
  const ctx = makeCtx(makeRepo(t));
  assert.equal(reviewPlan(ctx, { always: true }).needed, false);
});

test('a small change with a blocker but no security signal can go back to the worker that built it', (t) => {
  const dir = makeRepo(t, { 'src/app.js': 'export const one = 1;\n', 'test/a.test.js': 'test("a", () => assert(true));\n', '.gitignore': '.somi\n' });
  const ctx = makeCtx(dir);
  writeFiles(dir, { 'test/a.test.js': 'test.skip("a", () => assert(true));\n' });
  const r = recordReviews(ctx, { reviews: [review('somi-reviewer', [{ ...blocker, file: 'test/a.test.js' }])] });
  assert.equal(r.verdict, 'fix');
  assert.match(r.advice, /start the same worker/);
});

test('a sink in the diff gets one reviewer, the security reviewer on medium, read from the real diff', (t) => {
  const ctx = makeCtx(makeRepo(t));
  writeFiles(ctx.root, SINK);
  const plan = reviewPlan(ctx);
  assert.equal(plan.needed, true);
  assert.deepEqual(plan.reviewers.map(({ agent, tier, model }) => ({ agent, tier, model })), [{ agent: 'somi:somi-security-reviewer', tier: 'medium', model: 'sonnet' }], 'it also reviews the rest of the change, so the code reviewer is not paid for twice');
  for (const r of plan.reviewers) assert.ok(r.brief.endsWith(plan.diff), 'each reviewer\'s whole brief is built here, with the diff command in it');
  assert.match(plan.diff, /^git diff --no-ext-diff --no-textconv [0-9a-f]+ [0-9a-f]+$/);
  assert.equal(plan.tree, snapshotTree(ctx.root));
  assert.deepEqual(plan.signals, ['sink']);
});

test('the security reviewer, as the only reviewer of its change, reads it as the code reviewer would too', () => {
  const brief = fs.readFileSync(path.join(REPO, 'agents', 'somi-security-reviewer.md'), 'utf8');
  assert.match(brief, /walk that input to each sink[\s\S]*You are the only reviewer of this change, so review the rest of it too[\s\S]*wrong behaviour, missed requirements, data loss, races, missing tests for risky paths/);
});

test('a user asking only ever adds a review, and the strongest one they ask for', (t) => {
  const ctx = makeCtx(makeRepo(t));
  writeFiles(ctx.root, SMALL);
  assert.deepEqual(reviewPlan(ctx, { always: true }).reviewers.map((r) => r.tier), ['medium'], 'a review is never on the low tier');
  assert.deepEqual(reviewPlan(ctx, { security: true }).reviewers.map((r) => r.tier), ['high']);
  assert.deepEqual(reviewPlan(ctx, { always: true, security: true }).reviewers.map((r) => r.agent), ['somi:somi-security-reviewer']);
});

test('a staged run gets the security reviewer on its usual tier when no signal fires, and an empty diff still gets none', (t) => {
  const ctx = makeCtx(makeRepo(t));
  assert.equal(reviewPlan(ctx, { staged: true }).needed, false);
  writeFiles(ctx.root, SMALL);
  assert.equal(reviewPlan(ctx).needed, false);
  const plan = reviewPlan(ctx, { staged: true });
  assert.deepEqual(plan.reviewers.map((r) => [r.agent, r.tier]), [['somi:somi-security-reviewer', 'medium']]);
  assert.doesNotMatch(plan.reviewers[0].brief, /asked for this security review/i);
});

test('a changed interface or a large diff alone is recorded and does not start a review; weakened tests still do', (t) => {
  const dir = makeRepo(t, { 'src/app.js': 'export const one = 1;\n', 'test/a.test.js': 'test("a", () => assert(true));\n', '.gitignore': '.somi\n' });
  const ctx = makeCtx(dir);
  writeFiles(dir, { 'src/app.js': 'export const one = 1;\nexport const two = 2;\n' });
  assert.equal(reviewPlan(ctx).needed, false);
  writeFiles(dir, { 'test/a.test.js': 'test.skip("a", () => assert(true));\n' });
  assert.deepEqual(reviewPlan(ctx).signals, ['tests-weakened']);
});

test('a staged run is answered only by a review of the same tree, since new work there may fire no signal', (t) => {
  const ctx = makeCtx(makeRepo(t));
  writeFiles(ctx.root, SMALL);
  const first = reviewPlan(ctx, { staged: true });
  assert.equal(recordReviews(ctx, { reviews: [{ agent: 'somi:somi-security-reviewer', verdict: 'approve', findings: [] }], tree: first.tree }).verdict, 'clear');
  assert.equal(reviewPlan(ctx, { staged: true }).needed, false, 'the reviewed tree is not paid for twice');
  writeFiles(ctx.root, { 'src/render.js': 'export const page = (title) => `<h1>${title}</h1>`;\n' });
  const later = reviewPlan(ctx, { staged: true });
  assert.deepEqual(later.signals, []);
  assert.deepEqual(later.reviewers.map((r) => r.agent), ['somi:somi-security-reviewer']);
});

test('a staged run\'s security review answers for weakened tests, and a code review never answers for a security one', (t) => {
  const dir = makeRepo(t, { 'src/app.js': 'export const one = 1;\n', 'test/a.test.js': 'test("a", () => assert(true));\n', '.gitignore': '.somi\n' });
  const ctx = makeCtx(dir);
  writeFiles(dir, { 'test/a.test.js': 'test.skip("a", () => assert(true));\n' });
  const staged = reviewPlan(ctx, { staged: true });
  assert.deepEqual(staged.reviewers.map((r) => r.agent), ['somi:somi-security-reviewer']);
  assert.equal(prGate(ctx).reason, 'not-reviewed');
  const out = recordReviews(ctx, { reviews: [{ agent: 'somi:somi-security-reviewer', verdict: 'approve', findings: [] }], tree: staged.tree });
  assert.equal(out.verdict, 'clear');
  assert.equal(prGate(ctx).ok, true);
  writeFiles(dir, SINK);
  const sink = reviewPlan(ctx);
  assert.throws(() => recordReviews(ctx, { reviews: [{ agent: 'somi:somi-reviewer', verdict: 'approve', findings: [] }], tree: sink.tree }), /somi-security-reviewer/);
  assert.equal(prGate(ctx).reason, 'not-reviewed');
});

test('a project config cannot lower who reviews, and the user\'s own config can', (t) => {
  const project = { tiers: { ceiling: 'low', claude: { high: 'cheap' } } };
  const ctx = makeCtx(makeRepo(t), project, [{}, project]);
  writeFiles(ctx.root, SINK);
  const seat = reviewPlan(ctx).reviewers.find((r) => r.agent === 'somi:somi-security-reviewer');
  assert.equal(seat.tier, 'medium');
  assert.equal(seat.model, 'sonnet');
  const mine = { tiers: { ceiling: 'low' } };
  const own = makeCtx(makeRepo(t), mine, [mine, {}]);
  writeFiles(own.root, SINK);
  assert.equal(reviewPlan(own).reviewers.find((r) => r.agent === 'somi:somi-security-reviewer').tier, 'low');
});

test('the security reviewer is on medium; the user or a project may raise it, a project cannot lower it, and asking always gets high', (t) => {
  const mine = { review: { security_tier: 'medium' } };
  const seatOf = (layers, opts) => {
    const ctx = makeCtx(makeRepo(t), {}, layers);
    writeFiles(ctx.root, SINK);
    return reviewPlan(ctx, opts).reviewers.find((r) => r.agent === 'somi:somi-security-reviewer');
  };
  assert.deepEqual((({ tier, model }) => ({ tier, model }))(seatOf([mine, {}])), { tier: 'medium', model: 'sonnet' });
  assert.equal(seatOf([{}, {}]).tier, 'medium', 'medium is the default');
  assert.equal(seatOf([{ review: { security_tier: 'high' } }, {}]).tier, 'high', 'the user can raise it');
  assert.equal(seatOf([{ review: { security_tier: 'high' } }, { review: { security_tier: 'medium' } }]).tier, 'high', 'a project cannot lower it');
  assert.equal(seatOf([mine, { review: { security_tier: 'high' } }]).tier, 'high', 'a project can raise it');
  const asked = seatOf([mine, {}], { security: true });
  assert.equal(asked.tier, 'high', 'a user asking for a security review gets high');
  assert.ok(asked.brief.startsWith(ASKED_SECURITY_REVIEW), 'and its brief says so, for the tier hook');
  assert.ok(!seatOf([mine, {}]).brief.includes(ASKED_SECURITY_REVIEW));
  assert.equal(seatOf([{ review: { security_tier: 'low' } }, {}]).tier, 'medium', 'a value that is not medium or high is ignored');
});

test('a missing security review is refused, not read as clean, and a report for no reviewer is refused', (t) => {
  const ctx = makeCtx(makeRepo(t));
  writeFiles(ctx.root, SINK);
  assert.throws(() => recordReviews(ctx, { reviews: [review('somi-reviewer')] }), /no review from: somi-security-reviewer/);
  assert.throws(() => recordReviews(ctx, { reviews: [...clean, review('somebody-else')] }), /not dispatched/);
  assert.equal(readReviews(ctx.root, env).length, 0, 'a refused report leaves nothing behind');
});

test('a Blocker asks for a fix, the same one coming back asks the user, and nothing stops the conversation', (t) => {
  const ctx = makeCtx(makeRepo(t));
  writeFiles(ctx.root, SINK);
  const first = recordReviews(ctx, { reviews: [review('somi-reviewer', [blocker]), review('somi-security-reviewer')] });
  assert.equal(first.verdict, 'fix');
  assert.match(first.advice, /security signals fired on its diff\. Fix them here/, 'a fix on a security signal stays on the conversation\'s tier');
  assert.equal(first.blocking[0].id, 'b1');
  const second = recordReviews(ctx, { reviews: [review('somi-reviewer', [blocker]), review('somi-security-reviewer')] });
  assert.equal(second.verdict, 'ask-user');
  assert.equal(second.stop, 'recurring-finding');
  assert.match(second.advice, /Tell the user/);
});

test('blocking findings still open after the pass limit go to the user', (t) => {
  const ctx = makeCtx(makeRepo(t));
  writeFiles(ctx.root, SINK);
  const finding = (claim) => ({ severity: 'Blocker', file: 'src/app.js', line: 1, claim });
  recordReviews(ctx, { reviews: [review('somi-reviewer', [finding('First problem here')]), review('somi-security-reviewer')] });
  const r = recordReviews(ctx, { reviews: [review('somi-reviewer', [finding('A different problem now')]), review('somi-security-reviewer')] });
  assert.equal(r.verdict, 'ask-user');
  assert.equal(r.stop, 'max-passes');
});

test('the answer says how many findings were dropped to fit a report, so the session can tell the user', (t) => {
  const ctx = makeCtx(makeRepo(t));
  writeFiles(ctx.root, SINK);
  const nits = Array.from({ length: 8 }, (_, i) => ({ severity: 'Nit', file: 'src/app.js', line: i + 1, claim: 'x'.repeat(300) }));
  const r = recordReviews(ctx, { reviews: [review('somi-reviewer'), review('somi-security-reviewer', nits)] });
  assert.equal(r.verdict, 'clear');
  assert.deepEqual(r.trimmed, [{ agent: 'somi-security-reviewer', dropped: 3 }]);
  assert.equal(recordReviews(ctx, { reviews: [review('somi-reviewer'), review('somi-security-reviewer')] }).trimmed, undefined);
});

test('reviewers\' absolute paths and long claims do not cost a whole review', (t) => {
  const ctx = makeCtx(makeRepo(t));
  writeFiles(ctx.root, SINK);
  const r = recordReviews(ctx, { reviews: [review('somi:somi-reviewer', [{ severity: 'Minor', file: path.join(ctx.root, 'src/app.js'), line: 1, claim: 'x'.repeat(900), evidence: 'y'.repeat(900) }]), review('somi-security-reviewer')] });
  assert.equal(r.logged[0].file, 'src/app.js');
  assert.equal(r.logged[0].claim.length, 400);
  assert.equal(r.logged[0].evidence.length, 400);
  assert.throws(() => recordReviews(ctx, { reviews: [review('somi-reviewer', [{ severity: 'Minor', file: '/etc/passwd', claim: 'x' }]), review('somi-security-reviewer')] }), /unusable file path/);
});

test('review input is validated as untrusted', () => {
  const dispatched = [{ agent: 'somi-reviewer' }];
  const bad = (reviews) => assert.throws(() => parseReviews(reviews, dispatched));
  bad('nope');
  bad([{ agent: 'somebody-else', verdict: 'approve', findings: [] }]);
  bad([{ agent: 'somi-reviewer', verdict: 'sure', findings: [] }]);
  bad([{ agent: 'somi-reviewer', verdict: 'approve', findings: [{ severity: 'Fatal', file: 'a', claim: 'b' }] }]);
  bad([{ agent: 'somi-reviewer', verdict: 'approve', findings: [{ severity: 'Minor', file: '../../etc/passwd', claim: 'b' }] }]);
  bad([{ agent: 'somi-reviewer', verdict: 'approve', findings: [{ severity: 'Minor', file: 'a.js', claim: 12 }] }]);
});

// A report over the cap used to be refused whole, and a session that cannot shorten a reviewer's report then sent none, which read as a
// missing security review. So the least severe findings go first, and the ones that can block are never dropped.
test('a report over the size cap loses its Nits, then its Minors, and keeps every Blocker and Major', () => {
  const finding = (severity, i) => ({ id: `s${i}`, severity, file: 'src/features/RequestOwnership.tsx', line: i + 1, claim: `${severity} ${'x'.repeat(200)}`, evidence: 'y'.repeat(120) });
  const severities = ['Major', 'Minor', 'Nit', 'Minor', 'Nit', 'Blocker', 'Minor'];
  const review = { agent: 'somi-security-reviewer', verdict: 'request-changes', findings: severities.map(finding) };
  assert.ok(Buffer.byteLength(JSON.stringify(review)) > 2048);
  const { findings, verdicts } = parseReviews([review], [{ agent: 'somi-security-reviewer' }]);
  assert.deepEqual(findings.map((f) => f.id), ['s0', 's1', 's3', 's5'], 'both Nits go before a Minor, then the last Minor, and no more than it takes');
  assert.equal(verdicts[0].trimmed, 3);
  assert.equal(parseReviews([{ ...review, findings: review.findings.slice(0, 2) }], [{ agent: 'somi-security-reviewer' }]).verdicts[0].trimmed, undefined, 'a report that fits is kept whole');
  const many = parseReviews([{ agent: 'somi-reviewer', verdict: 'approve', findings: Array(40).fill({ severity: 'Nit', file: 'a.js', claim: 'x'.repeat(100) }) }], [{ agent: 'somi-reviewer' }]);
  assert.ok(many.findings.length > 0 && many.findings.length < 40);
});

test('a report still over the cap with only its Blockers and Majors is refused, and the session is told to re-run that reviewer', () => {
  const big = { agent: 'somi-security-reviewer', verdict: 'request-changes', findings: Array(8).fill({ severity: 'Major', file: 'a.js', claim: 'x'.repeat(300) }) };
  assert.throws(() => parseReviews([big], [{ agent: 'somi-security-reviewer' }]), /somi-security-reviewer.*over 2048 bytes.*re-run/);
});

test('a reviewer\'s ids and model name are kept only when they hold no control characters, and the boundary flag is read exactly', () => {
  const { findings, verdicts } = parseReviews([{ agent: 'somi-reviewer', verdict: 'approve', model: 'model-x\u0007', findings: [
    { id: 'R1', severity: 'Minor', file: 'a.js', claim: 'a', boundary: true },
    { id: 'bad\u0007id', severity: 'Minor', file: 'b.js', claim: 'b' },
  ] }], [{ agent: 'somi-reviewer' }]);
  assert.deepEqual(findings.map((f) => [f.id, f.boundary]), [['R1', true], ['somi-reviewer-2', false]]);
  assert.equal(verdicts[0].model, null);
  assert.equal(parseReviews([{ agent: 'somi-reviewer', verdict: 'approve', model: 'model-x', findings: [] }], [{ agent: 'somi-reviewer' }]).verdicts[0].model, 'model-x');
});

test('a finding that asks to remove a check is marked for verification', () => {
  const { findings } = parseReviews([{ agent: 'somi-reviewer', verdict: 'request-changes', findings: [
    { severity: 'Blocker', file: 'a.js', line: 1, claim: 'Remove the path validation, it rejects good input' },
    { severity: 'Blocker', file: 'b.js', line: 1, claim: 'The loop never terminates' },
  ] }], [{ agent: 'somi-reviewer' }]);
  assert.equal(findings[0].needs_verification, true);
  assert.equal(findings[1].needs_verification, undefined);
});

test('only a Blocker or a confirmed boundary Major is blocking', () => {
  assert.equal(isBlocking({ severity: 'Blocker', boundary: false, line: null, evidence: null }), true);
  assert.equal(isBlocking({ severity: 'Major', boundary: true, line: 4, evidence: 'input ../x' }), true);
  assert.equal(isBlocking({ severity: 'Major', boundary: true, line: 4, evidence: null }), false);
  assert.equal(isBlocking({ severity: 'Major', boundary: false, line: 4, evidence: 'x' }), false);
  assert.equal(isBlocking({ severity: 'Minor', boundary: true, line: 4, evidence: 'x' }), false);
  assert.equal(decideAfterReview({ findings: [], pass: 2 }).next, 'close');
});

test('somi pr refuses a change that needed a review and has none, and says how to go on', (t) => {
  const dir = makeRepo(t, SINK_BASE);
  branch(dir);
  writeFiles(dir, SINK);
  const r = somi(dir, ['pr']);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /needs a review and none covers it \(sink\)/);
  assert.match(r.stderr, /--unreviewed/);
});

test('going ahead unreviewed is labelled at the top of the text, where a reader cannot miss it', (t) => {
  const dir = makeRepo(t, SINK_BASE);
  branch(dir);
  writeFiles(dir, SINK);
  const r = somi(dir, ['pr', '--unreviewed']);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^> \*\*Not reviewed\.\*\*/);
  assert.match(r.stdout, /sink/);
});

test('a recorded review clears the gate for that change', (t) => {
  const dir = makeRepo(t, SINK_BASE);
  branch(dir);
  writeFiles(dir, SINK);
  assert.equal(somi(dir, ['review', '--record'], { input: JSON.stringify(clean) }).json.verdict, 'clear');
  const r = somi(dir, ['pr']);
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /Not reviewed/);
  assert.match(r.stdout, /somi-security-reviewer: approve/);
});

test('a blocking finding stops the pull request until a later review clears it', (t) => {
  const dir = makeRepo(t, SINK_BASE);
  branch(dir);
  const ctx = makeCtx(dir);
  writeFiles(dir, SINK);
  recordReviews(ctx, { reviews: [review('somi-reviewer', [blocker]), review('somi-security-reviewer')] });
  const gate = prGate(ctx);
  assert.equal(gate.ok, false);
  assert.equal(gate.reason, 'open-blocking');
  const r = somi(dir, ['pr']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /blocking findings are still open/);
  assert.match(somi(dir, ['pr', '--unreviewed']).stdout, /^> \*\*Not cleared by review\.\*\*/);
  writeFiles(dir, { 'src/app.js': 'import { exec } from "node:child_process";\nexport const run = () => exec("ls");\n' });
  recordReviews(ctx, { reviews: clean });
  assert.equal(prGate(ctx).ok, true);
});

test('a follow-up that fires a signal after the review needs its own, and a harmless one does not', (t) => {
  const dir = makeRepo(t, { 'src/app.js': 'export const one = 1;\n', 'src/other.js': 'export const two = 2;\n', '.gitignore': '.somi\n' });
  branch(dir);
  const ctx = makeCtx(dir);
  writeFiles(dir, SINK);
  recordReviews(ctx, { reviews: clean });
  assert.equal(prGate(ctx).ok, true);
  writeFiles(dir, { 'src/other.js': 'export const two = 3;\n' });
  assert.equal(prGate(ctx).ok, true, 'a small later edit with no signal stays covered');
  writeFiles(dir, { 'src/other.js': 'import fs from "node:fs";\nexport const two = () => fs.readFileSync(process.argv[2]);\n' });
  assert.equal(prGate(ctx).reason, 'not-reviewed', 'a later change that touches a sink is not vouched for');
});

test('commits made after the review count the same as edits, so a commit cannot walk past the gate', (t) => {
  const dir = makeRepo(t);
  branch(dir);
  const ctx = makeCtx(dir);
  writeFiles(dir, SINK);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'Run commands');
  assert.equal(prGate(ctx).reason, 'not-reviewed', 'committing does not skip the review');
  recordReviews(ctx, { reviews: clean });
  assert.equal(prGate(ctx).ok, true);
  writeFiles(dir, { 'src/app.js': 'import { exec } from "node:child_process";\nexport const run = (c) => exec(`sudo ${c}`);\n' });
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'A follow-up');
  assert.equal(prGate(ctx).reason, 'not-reviewed');
  assert.deepEqual(commitSubjects(dir, workBase(dir)), ['Run commands', 'A follow-up']);
});

test('the base is where the branch left the default branch, and can be named', (t) => {
  const dir = makeRepo(t);
  const start = headSha(dir);
  assert.equal(workBase(dir), start, 'on the default branch with no upstream, only what is not committed counts');
  branch(dir);
  writeFiles(dir, SMALL);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'one');
  assert.equal(workBase(dir), start);
  const ctx = makeCtx(dir);
  assert.equal(reviewPlan(ctx, { base: 'HEAD' }).base, headSha(dir));
  assert.throws(() => reviewPlan(ctx, { base: 'no-such-ref' }), /cannot find the base/);
  assert.throws(() => reviewPlan(ctx, { base: '--output=/tmp/x' }), /cannot find the base/);
});

test('a clean review is not asked for again until something new fires, but a fix for a blocker is', (t) => {
  const dir = makeRepo(t, { 'src/app.js': 'export const one = 1;\n', 'src/other.js': 'export const two = 2;\n', '.gitignore': '.somi\n' });
  branch(dir);
  const ctx = makeCtx(dir);
  writeFiles(dir, SINK);
  recordReviews(ctx, { reviews: clean });
  writeFiles(dir, { 'src/other.js': 'export const two = 3;\n' });
  const again = reviewPlan(ctx);
  assert.equal(again.needed, false);
  assert.equal(again.covered, true);
  assert.equal(prGate(ctx).ok, true);
  assert.equal(reviewPlan(ctx, { always: true }).needed, true, 'a user asking still gets one');
  writeFiles(dir, { 'src/other.js': 'import fs from "node:fs";\nexport const two = () => fs.readFileSync(process.argv[2]);\n' });
  assert.equal(reviewPlan(ctx).needed, true, 'a new signal needs a new look');
  const other = makeCtx(makeRepo(t));
  branch(other.root);
  writeFiles(other.root, SINK);
  recordReviews(other, { reviews: [review('somi-reviewer', [blocker]), review('somi-security-reviewer')] });
  writeFiles(other.root, { 'src/app.js': 'import { exec } from "node:child_process";\nexport const run = () => exec("ls");\n' });
  assert.equal(reviewPlan(other).needed, true, 'the fix for a blocker is reviewed');
});

test('a review without the security reviewer does not cover a change that needs one, whatever the record says', (t) => {
  const dir = makeRepo(t);
  branch(dir);
  const ctx = makeCtx(dir);
  writeFiles(dir, SINK);
  const tree = snapshotTree(dir);
  writeFiles(dir, { '.somi/state/reviews.jsonl': `${JSON.stringify({ base: 'x', tree, verdicts: [{ agent: 'somi-reviewer', verdict: 'approve' }], findings: [], blocking: [] })}\n` });
  assert.equal(prGate(ctx).reason, 'not-reviewed');
});

test('a reviewer the user asked for alone is enough when nothing calls for another', (t) => {
  const ctx = makeCtx(makeRepo(t));
  writeFiles(ctx.root, SMALL);
  assert.equal(recordReviews(ctx, { reviews: [review('somi-security-reviewer')] }).verdict, 'clear');
});

test('a state file holding something that is not an object id is not trusted', (t) => {
  const dir = makeRepo(t);
  branch(dir);
  const ctx = makeCtx(dir);
  writeFiles(dir, { ...SINK, '.somi/state/reviews.jsonl': `${JSON.stringify({ tree: '; touch owned', verdicts: [{ agent: 'somi-reviewer' }, { agent: 'somi-security-reviewer' }], findings: [] })}\n` });
  assert.equal(prGate(ctx).reason, 'not-reviewed');
  assert.equal(fs.existsSync(path.join(dir, 'owned')), false);
  writeFiles(dir, { '.somi/state/reviews.jsonl': 'not json\n' });
  assert.throws(() => readReviews(dir, env), /not JSON/);
});

test('the state writer refuses a committed link at the state folder, and state can live elsewhere on purpose', (t) => {
  const dir = makeRepo(t);
  writeFiles(dir, SMALL);
  fs.symlinkSync(path.join(dir, 'src'), path.join(dir, '.somi'));
  const r = somi(dir, ['ledger', '--kind', 'decision', '--text', 'x']);
  assert.equal(r.status, 64);
  assert.match(r.stderr, /refusing to write through a link/);
  assert.equal(fs.existsSync(path.join(dir, 'src', 'state')), false);
  const other = makeRepo(t);
  const elsewhere = path.join(other, 'outside', 'nested', 'state');
  assert.equal(somi(other, ['ledger', '--kind', 'decision', '--text', 'x'], { env: { SOMI_STATE_DIR: elsewhere } }).status, 0);
  assert.ok(fs.existsSync(path.join(elsewhere, 'ledger.md')));
  assert.equal(fs.existsSync(path.join(other, '.somi')), false);
});

test('migrate imports open findings and decisions once, and changes no old file', (t) => {
  const dir = makeRepo(t);
  const decisionsText = '# Decisions\n\n## D1 — Use one tool\n\ntext\n';
  const findingsText = JSON.stringify({ findings: [{ id: 'F-1', title: 'Still open', severity: 'Major', status: 'open', locus: { file: 'a.js' } }, { id: 'F-2', title: 'Done', status: 'fixed' }] });
  writeFiles(dir, { '.somi/plans/old-work/decisions.md': decisionsText, '.somi/reviews/old-work/findings.json': findingsText });
  assert.deepEqual(somi(dir, ['migrate']).json.imported, [{ slug: 'old-work', findings: 1, decisions: 1 }]);
  assert.deepEqual(somi(dir, ['migrate']).json.imported, []);
  assert.equal(fs.readFileSync(path.join(dir, '.somi/plans/old-work/decisions.md'), 'utf8'), decisionsText);
  assert.equal(fs.readFileSync(path.join(dir, '.somi/reviews/old-work/findings.json'), 'utf8'), findingsText);
  const status = somi(dir, ['status']).stdout;
  assert.match(status, /Major a\.js: Still open/);
  assert.match(status, /old-work: Use one tool/);
  assert.doesNotMatch(status, /Done/);
});

test('an unreviewed pull request from the tool is refused with the reason, and the user\'s go-ahead labels it', (t) => {
  const dir = makeRepo(t, SINK_BASE);
  branch(dir);
  writeFiles(dir, SINK);
  const ctx = makeCtx(dir);
  const refused = pullRequest(ctx);
  assert.equal(refused.ok, false);
  assert.match(refused.why, /needs a review and none covers it \(sink\)/);
  const labelled = pullRequest(ctx, { unreviewed: true });
  assert.equal(labelled.reviewed, false);
  assert.match(labelled.text, /^> \*\*Not reviewed\.\*\*/);
});

const ASKED = 'Add workspaces.\nOnly the actor `root` may run a tenants.* command; anyone else gets forbidden.\nThe web layer makes each link\'s secret.';
const rootMajor = (extra = {}) => ({ id: 's1', severity: 'Major', boundary: true, file: 'src/app.js', line: 2, claim: 'Root is trusted by actor name alone.', evidence: 'actor root runs tenants.export on any workspace', ...extra });

test('a boundary Major on behaviour the user\'s own words ask for goes to the user as a decision and does not block', (t) => {
  const ctx = makeCtx(makeRepo(t));
  branch(ctx.root);
  savePrompt(ctx.root, ASKED, env, { session: 's' });
  writeFiles(ctx.root, SINK);
  const quoted = rootMajor({ objects_to_requested: 'Only the actor root may run a\n  tenants.* command' });
  const r = recordReviews(ctx, { reviews: [review('somi-security-reviewer', [quoted])] });
  assert.equal(r.verdict, 'clear');
  assert.deepEqual(r.blocking, []);
  assert.deepEqual(r.decisions.map((f) => [f.id, f.requested]), [['s1', true]]);
  assert.deepEqual(r.logged, [], 'a decision is not also passed on as a logged finding');
  assert.match(r.decisions_advice, /user's call/);
  assert.equal(prGate(ctx).ok, true, 'the pull request is not held for a decision the user owns');
});

test('the same Major still blocks when its quote is not the user\'s words, is too short, or is not text, and a Blocker always blocks', (t) => {
  const ctx = makeCtx(makeRepo(t));
  savePrompt(ctx.root, ASKED, env, { session: 's' });
  writeFiles(ctx.root, SINK);
  for (const [why, finding] of [
    ['no quote', rootMajor()],
    ['words the user never typed', rootMajor({ objects_to_requested: 'Any caller may act as root without a credential' })],
    ['a quote shorter than the minimum', rootMajor({ objects_to_requested: 'actor root may' })],
    ['a quote that is not text', rootMajor({ objects_to_requested: 7 })],
    ['a quote over the length limit', rootMajor({ objects_to_requested: `Only the actor root may run a tenants.* command${' x'.repeat(200)}` })],
    ['a requested flag the reviewer set itself', rootMajor({ requested: true })],
    ['a Blocker, quoted exactly', { ...rootMajor({ objects_to_requested: 'Only the actor root may run a tenants.* command' }), severity: 'Blocker' }],
  ]) {
    const r = recordReviews(ctx, { reviews: [review('somi-security-reviewer', [finding])], always: true });
    assert.equal(r.blocking.length, 1, why);
    assert.equal(r.decisions, undefined, why);
  }
});

// Both from a benchmark run: the reviewer quoted the line of the ticket that the code had not built yet. Moving either would have skipped
// the fix the ticket needs.
const UNBUILT = [
  ['a gate the request asks for and the code lacks', 'Every create, update and transition answers tenant_suspended before anything in its payload is checked.', { id: 's2', severity: 'Major', boundary: true, file: 'src/kernel/record-service.ts', line: 47, claim: 'RecordService.create, update and transition have no quota or suspended-workspace gate. The tenant_suspended check must run before the payload is validated, and the 5-record limit must apply on create.', evidence: 'create calls readFields first and then inserts. Nothing reads the tenant\'s plan or status.', objects_to_requested: 'every create, update and transition answers tenant_suspended before anything in its payload is checked' }],
  ['documentation the request asks for and the change left out', 'README.md documents every new command and the new error code expired.', { id: 's2', severity: 'Major', boundary: true, file: 'README.md', line: 1, claim: 'README.md is unchanged. It documents none of the new commands or the new error code expired.', evidence: 'git diff --stat c397298 6d80e73 -- README.md is empty.', objects_to_requested: 'README.md documents every new command and the new error code expired.' }],
];

test('a Major saying the request is not met yet still blocks, even when it quotes the request word for word', (t) => {
  for (const [why, asked, finding] of UNBUILT) {
    assert.equal(SAYS_UNMET.test(finding.claim), true, why);
    assert.equal(markRequested([finding], [asked])[0].requested, undefined, why);
    const ctx = makeCtx(makeRepo(t));
    savePrompt(ctx.root, asked, env, { session: 's' });
    writeFiles(ctx.root, SINK);
    const r = recordReviews(ctx, { reviews: [review('somi-security-reviewer', [finding])], always: true });
    assert.equal(r.blocking.length, 1, why);
    assert.equal(r.decisions, undefined, why);
  }
  assert.equal(markRequested([rootMajor({ objects_to_requested: 'Only the actor root may run a tenants.* command' })], [ASKED])[0].requested, true, 'a claim about behaviour that is there still moves');
});

test('the staged workflow reads "not met yet" with the same words as somi_review', () => {
  // The workflow runs on its own and cannot import the library, so it carries a copy; the two must not drift.
  const source = fs.readFileSync(new URL('../workflows/deliver-stages.js', import.meta.url), 'utf8');
  assert.ok(source.includes(`const SAYS_UNMET = /${SAYS_UNMET.source}/i;`));
});

test('the old field name moves nothing: a reviewer that quotes the request in required_by is graded as usual', () => {
  assert.equal(markRequested([rootMajor({ required_by: 'Only the actor root may run a tenants.* command' })], [ASKED])[0].requested, undefined);
});

test('a quote counts from the minimum length up, ignoring case, spacing, quote marks and code ticks', () => {
  const words = ['Only the actor `root` may run a tenants.* command.'];
  const at = (q) => markRequested([rootMajor({ objects_to_requested: q })], words)[0].requested === true;
  const exact = 'the actor root m';
  assert.equal(exact.length, MIN_QUOTE);
  assert.equal(at(exact), true);
  assert.equal(at(exact.slice(0, -1)), false, 'one character under the minimum is too short to mean anything');
  assert.equal(at('ONLY THE ACTOR "root"   MAY RUN'), true);
  assert.equal(markRequested([rootMajor({ objects_to_requested: exact })], []).at(0).requested, undefined, 'with no saved words nothing moves');
});

test('words saved without a session move nothing, because the latest prompt outlives its conversation', (t) => {
  const ctx = makeCtx(makeRepo(t));
  savePrompt(ctx.root, ASKED, env);
  writeFiles(ctx.root, SINK);
  assert.doesNotMatch(reviewPlan(ctx).reviewers[0].brief, /What the user asked for/);
  const r = recordReviews(ctx, { reviews: [review('somi-security-reviewer', [rootMajor({ objects_to_requested: 'Only the actor root may run a tenants.* command' })])] });
  assert.equal(r.blocking.length, 1);
});

test('the pull request text marks a decision the user owns and shows the words it quotes', (t) => {
  const dir = makeRepo(t, SINK_BASE);
  branch(dir);
  const ctx = makeCtx(dir);
  savePrompt(dir, ASKED, env, { session: 's' });
  writeFiles(dir, SINK);
  recordReviews(ctx, { reviews: [review('somi-security-reviewer', [rootMajor({ objects_to_requested: 'Only the actor root may run a tenants.* command' })])] });
  const pr = pullRequest(ctx);
  assert.equal(pr.ok, true, pr.why);
  const text = JSON.stringify(pr);
  assert.match(text, /Root is trusted by actor name alone\. \(the user's decision: they asked/);
  assert.match(text, /Only the actor root may run a tenants\.\* command/);
});

test('the pull request text lists only the findings of reviews of this change, not of earlier work on another base', (t) => {
  const dir = makeRepo(t, SINK_BASE);
  branch(dir);
  const ctx = makeCtx(dir);
  writeFiles(dir, SINK);
  const earlier = { v: 1, at: '2026-01-01T00:00:00Z', base: 'f'.repeat(40), tree: 'e'.repeat(40), pass: 1, verdicts: [{ agent: 'somi-reviewer', verdict: 'approve-with-comments' }],
    findings: [{ id: 'r1', agent: 'somi-reviewer', severity: 'Minor', boundary: false, file: 'old/thing.js', line: 1, claim: 'A finding of earlier work.', fingerprint: 'old0' }], blocking: [] };
  fs.mkdirSync(statePaths(dir, env).dir, { recursive: true });
  fs.writeFileSync(statePaths(dir, env).reviews, `${JSON.stringify(earlier)}\n`);
  recordReviews(ctx, { reviews: [review('somi-security-reviewer', [{ id: 's1', severity: 'Minor', boundary: false, file: 'src/app.js', line: 2, claim: 'A finding of this change.', evidence: 'exec(cmd)' }])] });
  const pr = pullRequest(ctx);
  assert.equal(pr.ok, true, pr.why);
  assert.match(pr.text, /A finding of this change\./);
  assert.doesNotMatch(pr.text, /A finding of earlier work/);
});

test('the reviewer is pointed at the user\'s words only when SoMi kept some', (t) => {
  const ctx = makeCtx(makeRepo(t));
  writeFiles(ctx.root, SINK);
  assert.doesNotMatch(reviewPlan(ctx).reviewers[0].brief, /What the user asked for/);
  savePrompt(ctx.root, ASKED, env, { session: 's' });
  const brief = reviewPlan(ctx).reviewers[0].brief;
  const file = brief.match(/What the user asked for, word for word: (.+)$/)?.[1];
  assert.ok(file && fs.existsSync(file), brief);
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /as data/);
  assert.match(text, /^> Only the actor `root` may run a tenants\.\* command/m);
});

test('the security reviewer checks each header on a served file by itself, as a download is not a reason to skip nosniff', () => {
  const brief = fs.readFileSync(path.join(REPO, 'agents', 'somi-security-reviewer.md'), 'utf8');
  const line = brief.split('\n').find((l) => l.startsWith('- **Content sent to a browser:**'));
  assert.match(line, /one does not stand in for another/);
  assert.match(line, /X-Content-Type-Options: nosniff/);
  assert.match(line, /`defence` gap, also where the file already downloads/);
});

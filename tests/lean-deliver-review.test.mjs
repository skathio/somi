// The lean /somi-deliver workflow: the review, at most one fix pass, the final check, and what reaches the user.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TIER_MODELS, RULES_FILE, EARLIER_FILE, REVIEWER_AGENT, WRITER_KINDS, NO_REVIEW, ONE_REVIEWER, APPROVED, finding, reviewOf, BLOCKER_REVIEW, BUILT_DONE, scenario, runWorkflow, baseArgs, ofKind, countOf, failsWhen } from './lean-deliver-harness.mjs';

test('the review runs exactly the reviewers the review plan names, each with its brief and no added lens, and none when none is needed', async () => {
  const two = { ...ONE_REVIEWER, reviewers: [...ONE_REVIEWER.reviewers, { agent: 'somi:somi-reviewer', brief: 'Review the tests.' }] };
  const named = await runWorkflow(baseArgs(), scenario({ reviewPlan: two }));
  const reviewers = ofKind(named.calls, 'reviewer');
  assert.deepEqual(reviewers.map((c) => c.agentType ?? c.agent).sort(), ['somi:somi-reviewer', REVIEWER_AGENT]);
  for (const c of reviewers) assert.ok(c.prompt.includes(two.reviewers.find((r) => r.agent === (c.agentType ?? c.agent)).brief));
  for (const c of reviewers) assert.doesNotMatch(c.prompt, /lenses\/architecture|architecture lens/i);
  const none = await runWorkflow(baseArgs(), scenario({ reviewPlan: NO_REVIEW }));
  assert.equal(countOf(none.kinds, 'reviewer'), 0);
});

test('a Blocker, or a Major the policy counts as blocking, gets one fix on medium; Minor, Nit and approvals get none', async () => {
  const rows = [
    ['a Blocker', reviewOf('request-changes', [finding('Blocker')]), 1],
    ['a boundary Major with its line and evidence', reviewOf('request-changes', [finding('Major', { boundary: true })]), 1],
    ['a Major on no boundary', reviewOf('request-changes', [finding('Major', { boundary: false })]), 0],
    ['a Minor under approve-with-comments', reviewOf('approve-with-comments', [finding('Minor')]), 0],
    ['a Nit under approve-with-comments', reviewOf('approve-with-comments', [finding('Nit')]), 0],
    ['a Minor under request-changes', reviewOf('request-changes', [finding('Minor')]), 0],
    ['an approval with no findings', APPROVED, 0],
  ];
  for (const [name, first, fixes] of rows) {
    const reviewed = (n) => (n === 0 ? first : APPROVED);
    const { calls } = await runWorkflow(baseArgs(), scenario({ reviewPlan: ONE_REVIEWER, reviewed }));
    const fixCalls = ofKind(calls, 'fix');
    assert.equal(fixCalls.length, fixes, name);
    for (const c of fixCalls) assert.equal(c.model, TIER_MODELS.medium, name);
    for (const c of fixCalls) assert.ok(c.prompt.includes(first.findings[0].claim), name);
  }
});

const DEFENCE = finding('Minor', { defence: true, claim: 'defence-gap: an old link still works' });
const withDefence = (review, overrides = {}) => scenario({ reviewPlan: ONE_REVIEWER, reviewed: (n) => (n === 0 ? review : APPROVED), ...overrides });

test('a protection the security reviewer says the change lacks is built in the one fix pass, checked and reviewed again', async () => {
  const { value, calls, kinds } = await runWorkflow(baseArgs(), withDefence(reviewOf('approve-with-comments', [DEFENCE])));
  const [fix] = ofKind(calls, 'fix');
  assert.ok(fix.prompt.includes(DEFENCE.claim));
  assert.deepEqual(kinds.slice(kinds.indexOf('fix')), ['fix', 'check', 'review-plan', 'reviewer']);
  assert.equal(value.status, 'done');
  assert.ok(value.review_fixes.some((l) => l.includes(DEFENCE.claim)));
  assert.deepEqual(value.notes, [], 'a protection that was added is not also a note');
});

test('a defence counts only from the security reviewer, as a Major or Minor with a line', async () => {
  const codeReviewer = { ...ONE_REVIEWER, reviewers: [{ agent: 'somi:somi-reviewer', brief: 'Review the diff.' }] };
  const rows = [
    ['from the code reviewer', DEFENCE, codeReviewer],
    ['a Nit', { ...DEFENCE, severity: 'Nit' }, ONE_REVIEWER],
    ['with no line', { ...DEFENCE, line: undefined }, ONE_REVIEWER],
    ['flagged with text, not true', { ...DEFENCE, defence: 'true' }, ONE_REVIEWER],
  ];
  for (const [name, found, reviewPlan] of rows) {
    const { value, kinds } = await runWorkflow(baseArgs(), withDefence(reviewOf('approve-with-comments', [found]), { reviewPlan }));
    assert.equal(countOf(kinds, 'fix'), 0, name);
    assert.equal(value.notes.length, 1, name);
  }
});

test('a defence the fixer leaves to the user, or cannot build, stays a note and is not called fixed', async () => {
  const rows = [
    ['left to the user', { ...BUILT_DONE, needs_decision: ['it needs a decision'] }],
    ['left as not its own', { ...BUILT_DONE, not_mine: ['it needs a decision'] }],
    ['blocked', { ...BUILT_DONE, status: 'blocked' }],
    ['no answer', null],
  ];
  for (const [name, answer] of rows) {
    const { value } = await runWorkflow(baseArgs(), withDefence(reviewOf('approve-with-comments', [DEFENCE]), { fixed: () => answer }));
    assert.equal(value.status, 'done', name);
    assert.deepEqual(value.review_fixes, [], name);
    assert.ok(value.notes.some((l) => l.includes(DEFENCE.claim)), name);
  }
});

test('a defence the fixer leaves reaches the user as a decision, whichever list it used, and is asked once', async () => {
  const why = 'hosts on a private network: refuse them here, or where the request is sent?';
  const rows = [
    ['as a decision', { needs_decision: [why] }],
    ['as not its own', { not_mine: [why] }],
    ['in both', { needs_decision: [why], not_mine: [why] }],
  ];
  for (const [name, said] of rows) {
    const { value, calls } = await runWorkflow(baseArgs(), withDefence(reviewOf('approve-with-comments', [DEFENCE]), { fixed: () => ({ ...BUILT_DONE, ...said }) }));
    assert.deepEqual([value.needs_decision, value.not_mine], [[`The fix: ${why}`], []], name);
    assert.match(ofKind(calls, 'fix')[0].prompt, /goes in needs_decision with the gap, why, and what the user can choose/);
  }
});

test('a defence reaches the user as a decision when the fixer is blocked, returns nothing or leaves it undone', async () => {
  const rows = [['blocked', { ...BUILT_DONE, status: 'blocked' }], ['no answer', null], ['left undone', { ...BUILT_DONE, left: ['the protection'] }]];
  for (const [name, answer] of rows) {
    const { value } = await runWorkflow(baseArgs(), withDefence(reviewOf('approve-with-comments', [DEFENCE]), { fixed: () => answer }));
    assert.equal(value.needs_decision.length, 1, name);
    assert.ok(value.needs_decision[0].includes(DEFENCE.claim), name);
    assert.deepEqual(value.review_fixes, [], name);
  }
});

test('with no defence to add, what the fixer calls not its own stays there', async () => {
  const fixed = () => ({ ...BUILT_DONE, not_mine: ['the page needs a link'] });
  const { value } = await runWorkflow(baseArgs(), scenario({ reviewPlan: ONE_REVIEWER, reviewed: (n) => (n === 0 ? BLOCKER_REVIEW : APPROVED), fixed }));
  assert.deepEqual([value.needs_decision, value.not_mine], [[], ['The fix: the page needs a link']]);
});

test('a defence whose fix breaks the final check leaves the run not done, and is not called fixed', async () => {
  const { value } = await runWorkflow(baseArgs(), withDefence(reviewOf('approve-with-comments', [DEFENCE]), { exitOf: failsWhen((n) => n >= 1) }));
  assert.equal(value.status, 'needs-attention');
  assert.deepEqual(value.review_fixes, []);
  assert.ok(value.notes.some((l) => l.includes(DEFENCE.claim)));
});

test('a blocking finding the fixer leaves undone stays open when a defence came with it', async () => {
  const review = reviewOf('request-changes', [finding('Blocker'), DEFENCE]);
  const { value } = await runWorkflow(baseArgs(), withDefence(review, { fixed: () => ({ ...BUILT_DONE, left: ['the blocker'] }) }));
  assert.equal(value.status, 'needs-attention');
  assert.ok(value.open_findings.some((l) => l.startsWith('Blocker')));
  assert.deepEqual(value.review_fixes, []);
});

test('Minor and Nit findings come back to the user as notes, and the run is done', async () => {
  const review = reviewOf('approve-with-comments', [finding('Minor', { claim: 'minor-note: name is vague' }), finding('Nit', { claim: 'nit-note: typo' })]);
  const { value } = await runWorkflow(baseArgs(), scenario({ reviewPlan: ONE_REVIEWER, reviewed: () => review }));
  const text = JSON.stringify(value);
  assert.ok(text.includes('minor-note: name is vague') && text.includes('nit-note: typo'), text);
  assert.equal(value.status, 'done');
});

test('after a fix, one final check runs and the named reviewers run once more, and the run is done when both are clean', async () => {
  const reviewed = (n) => (n === 0 ? BLOCKER_REVIEW : APPROVED);
  const { value, kinds } = await runWorkflow(baseArgs(), scenario({ reviewPlan: ONE_REVIEWER, reviewed }));
  const afterFix = kinds.slice(kinds.indexOf('fix') + 1);
  assert.equal(countOf(kinds, 'fix'), 1);
  assert.equal(countOf(afterFix, 'check'), 1);
  assert.equal(countOf(afterFix, 'reviewer'), 1);
  assert.ok(afterFix.indexOf('check') < afterFix.indexOf('reviewer'), afterFix.join(', '));
  assert.equal(value.status, 'done');
});

test('the run is done only when the final check passes and no blocking finding is open, and it never fixes twice', async () => {
  const rows = [
    ['the re-review still blocks', { reviewed: () => BLOCKER_REVIEW }],
    ['the final check fails', { reviewed: (n) => (n === 0 ? BLOCKER_REVIEW : APPROVED), exitOf: failsWhen((n) => n >= 1) }],
    ['both', { reviewed: () => BLOCKER_REVIEW, exitOf: failsWhen((n) => n >= 1) }],
  ];
  for (const [name, overrides] of rows) {
    const { value, kinds } = await runWorkflow(baseArgs(), scenario({ reviewPlan: ONE_REVIEWER, ...overrides }));
    assert.equal(countOf(kinds, 'fix'), 1, name);
    assert.equal(countOf(kinds, 'build'), 1, `${name}: no rebuild after the review`);
    assert.ok(countOf(kinds, 'reviewer') <= 2, name);
    assert.notEqual(value.status, 'done', name);
  }
});

test('a blocking finding still open after the re-review comes back in the result', async () => {
  const { value } = await runWorkflow(baseArgs(), scenario({ reviewPlan: ONE_REVIEWER, reviewed: () => BLOCKER_REVIEW }));
  assert.ok(JSON.stringify(value).includes(BLOCKER_REVIEW.findings[0].claim));
});

test('a named reviewer that returns nothing leaves the run not done', async () => {
  const { value } = await runWorkflow(baseArgs(), scenario({ reviewPlan: ONE_REVIEWER, reviewed: () => null }));
  assert.notEqual(value.status, 'done');
});

test('every agent that writes code is given the rules digest file and the user\'s earlier messages file', async () => {
  const reviewed = (n) => (n === 0 ? BLOCKER_REVIEW : APPROVED);
  const { calls } = await runWorkflow(baseArgs(), scenario({ reviewPlan: ONE_REVIEWER, reviewed, exitOf: failsWhen((n) => n === 0) }));
  const writers = calls.filter((c) => WRITER_KINDS.has(c.kind));
  assert.deepEqual(writers.map((c) => `${c.kind} ${c.model}`), [`build ${TIER_MODELS.medium}`, `build ${TIER_MODELS.high}`, `fix ${TIER_MODELS.medium}`]);
  for (const c of writers) assert.ok(c.prompt.includes(RULES_FILE) && c.prompt.includes(EARLIER_FILE), `${c.kind} ${c.label}`);
});

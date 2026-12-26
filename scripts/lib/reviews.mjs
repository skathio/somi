// reviews.mjs: which review a change needs, what reviewers found, and whether it can leave. A review never blocks the conversation or
// a local commit. The one place it can stop anything is the outward step: SoMi will not write pull request text for a change that needed
// a review and has none, or that has an open blocking finding, unless the text says so at the top. Signals come from the real diff,
// and nothing in a project's config can lower them. The record is a tripwire like the rest of SoMi's hooks, not a security boundary.

import fs from 'node:fs';
import path from 'node:path';
import { readDiff, resolveRef, reviewDiffCommand, snapshotTree, workBase } from './git-tree.mjs';
import { ReviewInputError, decideAfterReview, isBlocking, markRequested, parseReviews } from './policy.mjs';
import { saveRequest, userWords } from './prompt.mjs';
import { computeSignals, RECORDED_ONLY, SECURITY_SIGNALS } from './signals.mjs';
import { StateError, appendStateFile, statePaths } from './state.mjs';
import { resolveSpawn, startFields } from './tiers.mjs';
import { ASKED_SECURITY_REVIEW, securityReviewTier } from './workflows.mjs';

const REVIEWER = 'somi-reviewer';
const SECURITY_REVIEWER = 'somi-security-reviewer';
const OBJECT_ID = /^[0-9a-f]{40,64}$/;
const REVIEWER_PROMPT = 'Fresh, read-only review. Run the diff command, read what you need, return only the JSON your instructions define.';
const TIERS = Object.freeze({ [REVIEWER]: 'medium', [SECURITY_REVIEWER]: 'medium' });
const bare = (agent) => String(agent ?? '').split(':').pop();

// The security reviewer also reviews a change as the code reviewer would, on the same tier, so its report answers for a code review.
// /somi-deliver seats it on every run, and a diff whose only signals are code-review ones would otherwise need a second reviewer.
const answers = (agents, needed) => agents.includes(needed) || (needed === REVIEWER && agents.includes(SECURITY_REVIEWER));

// Who reviews is review policy, so only the user's own config chooses the model and the effort, and a committed project config
// can only raise the security reviewer's tier. Judging a diff is judgement work: both reviewers run on medium, and the security reviewer on high when the
// user asks for a security review, the work was routed as sensitive, or either config sets review.security_tier to high.
const seat = (ctx, agent, { diff, asked, request }) => {
  const wanted = agent === SECURITY_REVIEWER ? securityReviewTier({ global: ctx.configLayers?.[0], project: ctx.configLayers?.[1] }, { asked }) : TIERS[agent];
  const spawn = resolveSpawn(ctx.configLayers?.[0] ?? {}, ctx.host, wanted);
  const marked = agent === SECURITY_REVIEWER && asked ? `${ASKED_SECURITY_REVIEW}\n\n` : '';
  return { agent: `somi:${agent}`, tier: spawn.tier, ...startFields(spawn), brief: `${marked}${REVIEWER_PROMPT}\n\nThe diff command:\n${diff}${request ? `\n\nWhat the user asked for, word for word: ${request}` : ''}` };
};

const triggers = (signals) => [...signals.review.filter((s) => !RECORDED_ONLY.includes(s)), ...signals.security];

export function readReviews(root, env = process.env) {
  let text;
  try { text = fs.readFileSync(statePaths(root, env).reviews, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  return text.split('\n').filter(Boolean).map((line) => {
    try { return JSON.parse(line); } catch { throw new StateError('reviews.jsonl has a line that is not JSON; SoMi will not guess at it'); }
  });
}

function baseOf(ctx, base) {
  if (base === undefined || base === null) return workBase(ctx.root);
  try { return resolveRef(ctx.root, base); } catch { throw new ReviewInputError(`cannot find the base ${JSON.stringify(String(base).slice(0, 80))}`); }
}

function signalsFor(ctx, from, to) {
  return computeSignals(readDiff(ctx.root, from, to), ctx.configLayers ?? []);
}

// What this change needs, read from the diff. `always` and `security` come from a user asking, and only ever add a reviewer. `staged`
// comes from /somi-deliver and adds the security reviewer on its usual tier, since a diff's names can miss every signal. `uncovered`
// lets only a review recorded as sensitive answer for a tree that needs a security reviewer; it adds no reviewer.
export function reviewPlan(ctx, { base, always = false, security = false, staged = false, uncovered = false } = {}) {
  const from = baseOf(ctx, base);
  const tree = snapshotTree(ctx.root);
  const signals = signalsFor(ctx, from, tree);
  const empty = signals.facts.files === 0;
  const fired = triggers(signals);
  const agents = [];
  // One reviewer per change. When a security signal fired, the security reviewer also reads the change as the code reviewer would, so
  // its attack paths and its defects come from one pass: a second reviewer on the same diff found little the first had not, at about
  // twice the cost.
  if (!empty && (signals.security.length > 0 || security || staged === true)) agents.push(SECURITY_REVIEWER);
  else if (!empty && (fired.length > 0 || always)) agents.push(REVIEWER);
  // A clean review still vouches for a change until something new fires, so acting on its comments does not pay for it again. A user asking
  // is the exception, and so is an open blocking finding, whose fix needs a look. A sensitive request is answered only by a sensitive review,
  // since a review on medium does not stand for the one on high it asks for.
  // A staged run's reviewer is there because a diff's names can miss every signal, so only a review of this very tree answers for it.
  const covered = agents.length > 0 && !always && !security && coveringReview(ctx, tree, { needed: agents, sensitive: uncovered && agents.includes(SECURITY_REVIEWER), exact: staged === true });
  if (covered && (covered.findings ?? []).filter(isBlocking).length === 0) return { needed: false, covered: true, reviewers: [], required: agents, base: from, tree, signals: fired };
  const diff = reviewDiffCommand(from, tree);
  const request = agents.length > 0 ? saveRequest(ctx.root, ctx.env) : null;
  return { needed: agents.length > 0, reviewers: agents.map((a) => seat(ctx, a, { diff, asked: security, request })), required: agents, base: from, tree, signals: fired, diff };
}

// Work the user routed as security-sensitive puts a security reviewer the diff calls for on high, with the words the tier hook keeps on
// high, as an asked review does. Only a true flag counts, and it adds no reviewer, so what fires a review stays the diff's signals.
// A review recorded for the tree on a lower tier does not answer a sensitive request, so the flag passes through as `security` would.
export function sensitiveReviewPlan(ctx, { sensitive = false, ...options } = {}) {
  const plan = reviewPlan(ctx, { ...options, uncovered: sensitive === true });
  if (sensitive !== true) return plan;
  return { ...plan, reviewers: plan.reviewers.map((r) => (bare(r.agent) === SECURITY_REVIEWER && r.tier !== 'high' ? onHigh(ctx, r) : r)) };
}
function onHigh(ctx, { model: _model, effort: _effort, ...reviewer }) {
  const spawn = resolveSpawn(ctx.configLayers?.[0] ?? {}, ctx.host, 'high');
  return { ...reviewer, tier: spawn.tier, ...startFields(spawn), brief: `${ASKED_SECURITY_REVIEW}\n\n${reviewer.brief}` };
}

// Hosts hand reviewers the absolute path of the working copy, and a report is not worth paying for twice over that.
const relativeFile = (root, file) => (typeof file === 'string' && path.isAbsolute(file) && path.relative(root, file) && !path.relative(root, file).startsWith('..') ? path.relative(root, file) : file);

function normalized(ctx, reviews) {
  if (!Array.isArray(reviews)) throw new ReviewInputError('reviews must be an array');
  return reviews.map((r) => (r !== null && typeof r === 'object' && !Array.isArray(r)
    ? { ...r, agent: bare(r.agent), findings: Array.isArray(r.findings) ? r.findings.map((f) => (f !== null && typeof f === 'object' ? { ...f, file: relativeFile(ctx.root, f.file) } : f)) : r.findings }
    : r));
}

const ADVICE = Object.freeze({
  fix: 'These findings block this change from leaving. Fix them where the change was made: if a worker built it, start the same worker with its brief and these findings below it, and otherwise fix them here. Then call somi_review with no reviews, run the reviewers it names, and record what they return. If a finding has needs_verification, check it first: a reviewer asking to remove a check is not enough reason to remove it.',
  fixHere: 'These findings block this change from leaving, and security signals fired on its diff. Fix them here, on this conversation\'s model, and not on a low worker, even if one built the change. Then call somi_review with no reviews, run the reviewers it names, and record what they return. If a finding has needs_verification, check it first: a reviewer asking to remove a check is not enough reason to remove it.',
  ask: 'Tell the user: blocking findings remain after repeated review passes. Show them, and let the user choose between more fixing and stopping. SoMi will not write clean pull request text until a review clears them.',
  decide: 'These findings are behaviour the user\'s own words ask for, so they do not block the change and they are the user\'s call. Show each one to the user briefly with the words it quotes, and do not change that behaviour unless the user asks.',
  close: 'Nothing here blocks the change. Pass the logged findings on to the user briefly, and do not act on them unless the user asks.',
});

export function recordReviews(ctx, { reviews, base, tree: reviewed, always = false, security = false, sensitive = false }) {
  const plan = reviewPlan(ctx, { base, always, security });
  const tree = OBJECT_ID.test(String(reviewed)) ? reviewed : plan.tree;
  const list = normalized(ctx, reviews);
  const named = list.map((r) => r?.agent).filter((a) => Object.hasOwn(TIERS, a));
  const dispatched = [...new Set([...plan.required.filter((a) => named.includes(a) || !answers(named, a)), ...named])].map((agent) => ({ agent }));
  const parsed = parseReviews(list, dispatched);
  const findings = markRequested(parsed.findings, userWords(ctx.root, ctx.env));
  const { verdicts } = parsed;
  const earlier = readReviews(ctx.root, ctx.env).filter((r) => r.base === plan.base);
  const pass = earlier.length + 1;
  const previousBlocking = earlier.at(-1)?.blocking ?? [];
  const decision = decideAfterReview({ findings, pass, previousBlocking });
  const blocking = findings.filter(isBlocking);
  const securityFired = plan.signals.some((s) => SECURITY_SIGNALS.includes(s));
  const record = { v: 1, at: ctx.now(), base: plan.base, tree, pass, verdicts, findings, blocking: blocking.map((f) => f.fingerprint), ...(sensitive === true ? { sensitive: true } : {}) };
  appendStateFile(ctx.root, statePaths(ctx.root, ctx.env).reviews, `${JSON.stringify(record)}\n`, ctx.env);
  const decisions = findings.filter((f) => f.requested);
  const logged = findings.filter((f) => !isBlocking(f) && !f.requested);
  const trimmed = verdicts.filter((v) => v.trimmed).map((v) => ({ agent: v.agent, dropped: v.trimmed }));
  return {
    verdict: decision.next === 'close' ? 'clear' : decision.next === 'fix' ? 'fix' : 'ask-user',
    pass,
    blocking,
    logged,
    advice: decision.next === 'fix' && securityFired ? ADVICE.fixHere : ADVICE[decision.next],
    ...(decision.stop ? { stop: decision.stop } : {}),
    ...(decisions.length ? { decisions, decisions_advice: ADVICE.decide } : {}),
    ...(trimmed.length ? { trimmed, trimmed_note: 'These reports were over the size cap, so their least severe findings were dropped to fit. Tell the user how many.' } : {}),
  };
}

// Whether a record still vouches for the tree now. A later change that fires no signal does not undo it. One that does needs its own look.
function covers(ctx, record, { tree, needed, exact = false }) {
  if (!OBJECT_ID.test(String(record.tree))) return false;
  const agents = (record.verdicts ?? []).map((v) => bare(v.agent));
  if (!needed.every((a) => answers(agents, a))) return false;
  if (record.tree === tree) return true;
  if (exact) return false;
  try { return triggers(signalsFor(ctx, record.tree, tree)).length === 0; } catch { return false; }
}

// `exact` lets only a review of this very tree answer, and `sensitive` only one recorded as sensitive.
const coveringReview = (ctx, tree, { needed, sensitive = false, exact = false }) => [...readReviews(ctx.root, ctx.env)].reverse().find((r) => (!sensitive || r.sensitive === true) && covers(ctx, r, { tree, needed, exact })) ?? null;

// The review gate. Findings are taken from the newest review that covers the tree, so a clean re-review clears an earlier blocker.
export function prGate(ctx, { base } = {}) {
  const plan = reviewPlan(ctx, { base });
  const covering = coveringReview(ctx, plan.tree, { needed: plan.required });
  if (!plan.needed && !covering) return { ok: true, plan, review: null };
  if (!covering) return { ok: false, reason: 'not-reviewed', signals: plan.signals, plan, review: null };
  const blocking = (covering.findings ?? []).filter(isBlocking);
  if (blocking.length > 0) return { ok: false, reason: 'open-blocking', blocking, plan, review: covering };
  return { ok: true, plan, review: covering };
}


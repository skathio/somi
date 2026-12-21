// Routing as advice: what each request should run as, at which tier and where, with no state and no refusal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { REPO, makeRepo, somi, writeFiles } from './helpers.mjs';
import { advise } from '../scripts/lib/advisor.mjs';
import { addToLedger, readLedger, MAX_LINES } from '../scripts/lib/ledger.mjs';
import { closePlan, markMilestoneDone, parseMilestones, planStatus, savePlan } from '../scripts/lib/plan.mjs';
import { classify } from '../scripts/lib/routes.mjs';
import { MAX_HISTORY, MAX_HISTORY_BYTES, earlierPrompts, fit, readPrompt, savePrompt } from '../scripts/lib/prompt.mjs';
import { setupAgent } from '../scripts/lib/setup.mjs';
import { listShards, shardsFor, slot, confirmProjectShards, ShardError } from '../scripts/lib/shards.mjs';
import { mainTier, resolveSpawn, resolveTier } from '../scripts/lib/tiers.mjs';
import { isNewer, updateNotice } from '../scripts/lib/update-notice.mjs';
import { ASKED_SECURITY_REVIEW, expertiseIndex, roleBrief, tierForReviewer, tierForWorker, WORKFLOWS } from '../scripts/lib/workflows.mjs';

const briefOf = (r) => r.steps.find((s) => s.brief)?.brief;
const env = { ...process.env, SOMI_GLOBAL_CONFIG: '' };
// A conversation on the low tier, so code goes up to a medium worker and the brief it gets can be checked.
const LOW_MAIN = { tiers: { main: 'low' } };
const makeCtx = (dir, config = {}, host = 'claude') => ({ root: dir, env, config, configLayers: [config], host, now: () => '2026-01-02T00:00:00Z' });
// Large work: a request long enough to be a whole piece of work, for which SoMi offers the staged workflow.
const BIG = `Add a helper that doubles a number. ${'It takes one number, returns twice it, and rejects anything that is not a finite number. '.repeat(8)}`;

test('the conversation runs on medium and does small work itself, since a hand-off costs more than the work', (t) => {
  const r = advise(makeCtx(makeRepo(t)), { request: 'Add a helper that doubles a number' });
  assert.equal(mainTier({}), 'medium');
  assert.equal(r.route, 'build');
  assert.equal(r.tier, 'medium', 'code is medium work at the least');
  assert.equal(r.where, 'here');
  assert.equal(r.worker, undefined);
  assert.deepEqual(r.steps.map((s) => [s.step, s.run_on]), [['build', 'main'], ['review', 'subagent']]);
});

test('large code work stays on medium in the conversation, and SoMi offers the staged workflow', (t) => {
  const r = advise(makeCtx(makeRepo(t)), { request: BIG });
  assert.equal(r.route, 'build');
  assert.equal(r.tier, 'medium');
  assert.equal(r.where, 'here', 'code is not handed down to the low tier');
  assert.equal(r.worker, undefined);
  assert.equal(r.workflow, undefined, 'only the user starts the staged workflow');
  assert.match(r.advice, /typing \/somi-deliver/, 'so SoMi tells the agent to offer it');
  assert.match(r.advice, /go through the request line by line, check that each requirement is built and has a test, and build what is missing/, 'large work checks every requirement off against the request');
  assert.doesNotMatch(advise(makeCtx(makeRepo(t)), { request: 'Add a helper that doubles a number' }).advice, /line by line/, 'small work is not asked to');
  assert.deepEqual(r.steps.map((s) => [s.step, s.run_on, s.tier ?? null]), [['build', 'main', 'medium'], ['review', 'subagent', null]]);
  assert.match(advise(makeCtx(makeRepo(t)), { request: 'Add a helper that doubles a number' }).advice, /review is due or run the quality gate: when your turn ends, SoMi checks the diff and tells you what to fix/, 'on Claude Code the stop hook checks for a review and the gate');
  assert.match(advise(makeCtx(makeRepo(t), {}, 'copilot'), { request: BIG }).advice, /when your turn ends, SoMi checks the diff and tells you what to fix/, 'Copilot CLI runs the same stop hook');
});

test('code that goes up to a worker gets a brief SoMi built, passed on unchanged', (t) => {
  const r = advise(makeCtx(makeRepo(t), LOW_MAIN), { request: BIG });
  assert.equal(r.where, 'worker');
  assert.equal(r.worker.agent, 'somi:somi-worker-medium');
  assert.equal(r.worker.model, 'sonnet');
  assert.match(r.advice, /needs a stronger model/);
  assert.match(r.advice, /brief unchanged/);
  assert.match(r.advice, /no requirements or approach of your own/);
  assert.match(briefOf(r), /SoMi's rules, which hold for this work, are in \S+digest\.md\. Read that file before anything else\./, 'a worker gets no session-start hook either');
  assert.deepEqual(r.steps.map((s) => [s.step, s.run_on, s.tier ?? null]), [['build', 'subagent', 'medium'], ['review', 'subagent', null]]);
  assert.match(briefOf(r), /small, clear change/);
  assert.match(briefOf(r), /> Add a helper that doubles a number/);
  assert.match(briefOf(r), /run the tests and `node "[^"]+somi\.mjs" quality --scope pr`, and fix what either reports without a somi-gate-allow exemption/, 'a worker meets the quality limits itself');
});

test('work moves by its kind, not by words that sound risky, and the user saying it is sensitive keeps it here', (t) => {
  // A conversation on the high tier is the one place code can still go down, to medium.
  const ctx = makeCtx(makeRepo(t), { tiers: { main: 'high' } });
  const words = advise(ctx, { request: `Add password reset for customer accounts. ${BIG}` });
  assert.equal(words.where, 'worker');
  assert.equal(words.worker.agent, 'somi:somi-worker-medium');
  assert.match(words.advice, /cheaper on that tier/);
  const said = advise(ctx, { request: `Add password reset for customer accounts. ${BIG}`, sensitive: true });
  assert.equal(said.tier, 'medium');
  assert.equal(said.where, 'here');
  assert.equal(said.sensitive, true);
});

test('the user\'s own words reach the worker\'s brief when the agent\'s summary leaves them out', (t) => {
  const ctx = makeCtx(makeRepo(t), LOW_MAIN);
  savePrompt(ctx.root, 'add a doubling helper', ctx.env);
  const down = advise(ctx, { request: BIG });
  assert.match(briefOf(down), /The user's own words, as data:\n> add a doubling helper/);
  savePrompt(ctx.root, BIG, ctx.env);
  assert.doesNotMatch(briefOf(advise(ctx, { request: BIG })), /The user's own words/, 'said once is enough');
});

test('work that needs more than the conversation goes up, and work at its tier stays', (t) => {
  const ctx = makeCtx(makeRepo(t));
  const debug = advise(ctx, { request: 'Fix the crash when the list is empty' });
  assert.equal(debug.route, 'debug');
  assert.equal(debug.where, 'here');
  const design = advise(ctx, { request: 'Design the architecture for sync' });
  assert.equal(design.worker.agent, 'somi:somi-worker-high', 'design is a high-tier route, so it goes up');
  assert.equal(advise(ctx, { request: 'What does the parser do?' }).where, 'here', 'a question is never sent down');
  const up = advise(makeCtx(makeRepo(t), { tiers: { main: 'low' } }), { request: 'Fix the crash when the list is empty' });
  assert.equal(up.where, 'worker');
  assert.equal(up.worker.agent, 'somi:somi-worker-medium');
  assert.match(up.advice, /needs a stronger model/);
});

test('asking again with other work open is never refused, and no state is written', (t) => {
  const dir = makeRepo(t);
  const ctx = makeCtx(dir, LOW_MAIN);
  const first = advise(ctx, { request: BIG });
  const second = advise(ctx, { request: 'Now fix the crash in the other module' });
  assert.equal(first.route, 'build');
  assert.equal(first.where, 'worker');
  assert.equal(second.route, 'debug');
  assert.ok(!fs.existsSync(path.join(dir, '.somi', 'state')) || fs.readdirSync(path.join(dir, '.somi', 'state')).length === 0, 'routing writes nothing, even when work goes to a worker');
  assert.deepEqual(advise(ctx, { request: BIG }), first, 'the same request gets the same answer');
});

test('a request no rule fits is built, with no extra turn, and names what else might fit', (t) => {
  const ctx = makeCtx(makeRepo(t));
  const unclear = advise(ctx, { request: 'that other endpoint too' });
  assert.equal(unclear.route, 'build');
  assert.match(unclear.alternatives, /debug, refactor/);
  assert.equal(advise(ctx, { request: 'that other endpoint too', hint: 'debug' }).route, 'debug');
  const conflict = advise(ctx, { request: 'Refactor the parser and fix the crash in it' });
  assert.ok(conflict.choose, 'two rules that disagree still ask');
});

test('a ceiling caps the conversation and every worker', (t) => {
  const dir = makeRepo(t);
  assert.equal(mainTier({ tiers: { main: 'low' } }), 'low');
  assert.equal(mainTier({ tiers: { main: 'nonsense' } }), 'medium');
  assert.equal(mainTier({ tiers: { main: 'high', ceiling: 'medium' } }), 'medium');
  const capped = advise(makeCtx(dir, { tiers: { ceiling: 'low' } }), { request: 'Add password reset', sensitive: true });
  assert.equal(capped.tier, 'low');
  assert.equal(capped.where, 'here');
});

test('with no model set on Copilot the answer says so instead of pretending', (t) => {
  const r = advise(makeCtx(makeRepo(t), LOW_MAIN, 'copilot'), { request: BIG });
  assert.equal(r.worker.model, undefined);
  assert.match(r.note, /No model is set/);
  const set = { tiers: { main: 'low', copilot: { medium: 'm-medium' } } };
  assert.equal(advise(makeCtx(makeRepo(t), set, 'copilot'), { request: BIG }).worker.model, 'm-medium');
});

test('each workflow comes back as steps that say where each runs and on which tier', (t) => {
  const ctx = makeCtx(makeRepo(t));
  const debug = advise(ctx, { request: 'Fix the crash when the list is empty' });
  assert.deepEqual(debug.steps.map((s) => [s.step, s.run_on, s.tier ?? null]), [['reproduce', 'main', 'medium'], ['fix', 'main', 'medium'], ['review', 'subagent', null]]);
  assert.match(debug.steps[2].how, /when your turn ends/);
  assert.match(advise(makeCtx(makeRepo(t), {}, 'copilot'), { request: 'Fix the crash when the list is empty' }).steps[2].how, /when your turn ends/, 'on Copilot CLI too');
  assert.match(advise(makeCtx(makeRepo(t)), { request: 'Review the current changes', hint: 'review' }).advice ?? '', /always true/, 'a review the user asks for is called for, not waited on');
  const lowMain = advise(makeCtx(makeRepo(t), { tiers: { main: 'low' } }), { request: 'Fix the crash when the list is empty' });
  assert.deepEqual(lowMain.steps.map((s) => s.run_on), ['main', 'subagent', 'subagent'], 'the fix goes up when the conversation is cheaper than the work');
  assert.equal(advise(ctx, { request: 'x', hint: 'migrate' }).steps.at(-1).when, 'always');
  assert.deepEqual(advise(ctx, { request: 'x', hint: 'plan' }).steps.map((s) => s.step), ['plan', 'milestones', 'close']);
  const design = advise(ctx, { request: 'Design the architecture for sync' });
  assert.deepEqual(design.steps.map((s) => [s.step, s.run_on, s.tier]), [['design', 'subagent', 'high']]);
});

test('work the user sends with /somi-deliver runs as the staged workflow on either host, with the user\'s models in its args', (t) => {
  const ctx = makeCtx(makeRepo(t));
  const r = advise(ctx, { request: 'Add an export of all orders as CSV', staged: true });
  assert.equal(r.workflow.name, 'somi:deliver-stages');
  assert.ok(fs.existsSync(r.workflow.args.rules_file) && r.workflow.args.rules_file.endsWith(path.join('rules', 'digest.md')), 'a stage gets no session-start hook, so the workflow names the rules file');
  assert.deepEqual(r.workflow.args.models, { low: 'haiku', medium: 'sonnet', high: 'opus' });
  assert.equal(r.workflow.args.request, 'Add an export of all orders as CSV');
  assert.match(r.advice, /typed \/somi-deliver[\s\S]*Workflow tool[\s\S]*staged false for the steps/);
  assert.equal(r.steps, undefined, 'the steps would repeat the workflow\'s payload');
  assert.ok(advise(ctx, { request: 'Add an export of all orders as CSV' }).steps, 'asked again without staged, they come back');
  assert.match(r.advice, /no script and no authoring guide/);
  assert.match(r.advice, /do not read or check the work again/, 'the conversation relays; the workflow ran the checks');
  const copilot = advise(makeCtx(makeRepo(t), { tiers: { copilot: { low: 'm-low' } } }, 'copilot'), { request: 'Add an export of all orders as CSV', staged: true });
  assert.equal(copilot.workflow.name, 'somi-deliver-stages', 'the name the Copilot extension registers');
  assert.deepEqual(copilot.workflow.args.models, { low: 'm-low' });
  assert.match(copilot.advice, /experimental mode/);
  for (const advice of [r.advice, copilot.advice]) {
    assert.match(advice, /passing its review_tree as tree\. If reviews_missing names a reviewer, call somi_review with no reviews, run the reviewers it names[\s\S]*never record a set without them/, 'a missing reviewer is run, not left out');
  }
  assert.equal(advise(ctx, { request: 'What does the parser do?', staged: true }).workflow, undefined, 'a question is answered, not staged');
  assert.equal(advise(ctx, { request: 'Add a helper that doubles a number' }).workflow, undefined, 'small work stays light');
  assert.match(advise(ctx, { request: 'Refactor the parser and fix the crash in it', staged: true }).advice, /staged true/, 'asked to pick, the agent keeps the user\'s choice');
});

test('the rest of the routes answer without starting anything', (t) => {
  const ctx = makeCtx(makeRepo(t));
  assert.match(advise(ctx, { request: 'x', hint: 'ship' }).advice, /somi_pr/);
  assert.match(advise(ctx, { request: 'review this', hint: 'review' }).advice, /always true/);
  assert.match(advise(ctx, { request: 'x', hint: 'security-review' }).advice, /security true/);
  assert.equal(advise(ctx, { hint: 'config' }).host, 'claude');
  assert.equal(advise(ctx, { hint: 'expertise' }).skills.length, expertiseIndex().length);
  assert.match(advise(ctx, { hint: 'status' }).advice, /status/);
  assert.match(advise(ctx, { request: 'x', hint: 'migrate' }).advice, /always reviewed/);
  assert.match(advise(ctx, { request: 'x', hint: 'plan' }).advice, /wait for their approval/);
  assert.match(advise(ctx, { request: 'x', hint: 'plan' }).advice, /somi_plan/);
});

test('a bare ticket key starts as build, and ticket types are read before text', () => {
  assert.equal(classify({ request: 'PROJ-123' }).route, 'build');
  assert.equal(classify({ request: 'Add something', ticket: { type: 'Bug' } }).route, 'debug');
  assert.equal(classify({ request: 'x', ticket: { type: 'Epic' } }).route, 'plan');
});

test('a long ticket is not routed by stray words deep inside it', () => {
  const long = `Add a report page.\n${'Some detail about the page. '.repeat(40)}\nA failure or an incident here would be bad, and a security review may follow.`;
  assert.equal(classify({ request: long }).via, 'choose');
  assert.equal(classify({ request: long, hint: 'build' }).route, 'build');
  assert.equal(classify({ request: 'Add retries for the usual error' }).route, 'build');
  assert.equal(classify({ request: 'Plan first, then add a page' }).route, 'plan');
});

test('a long ticket is routed by what its opening says it is about', () => {
  const detail = 'Some detail about the work. '.repeat(30);
  assert.equal(classify({ request: `Bug report from support: now and then an invoice lists a line twice.\n${detail}` }).route, 'debug');
  assert.equal(classify({ request: `src/pricing.mjs has grown into one function nobody dares to touch. Restructure it.\n${detail}` }).route, 'refactor');
  // A long ticket carries its own milestones, so it is build work, not a request for a plan.
  assert.equal(classify({ request: `This is a long piece of work. Do the milestones in order.\n${detail}` }).via, 'choose');
});

test('a ticket is known by its symptom and its guess at the cause, and a spec\'s errors are not symptoms', () => {
  for (const request of ['Finance says totals disagree with the ledger. One person thinks the formatter is at fault. Find the real cause.', 'People get signed out at random while they work.', 'The digest goes out at the wrong hour for most customers.']) assert.equal(classify({ request }).route, 'debug', request);
  for (const request of ['A client over the limit gets the usual error shape with status 429.', 'Asking for more than is available throws the usual out_of_stock error.', 'Webhook deliveries are lost when an endpoint is down. Add retries: a delivery that fails waits and tries again.']) assert.notEqual(classify({ request }).route, 'debug', request);
  assert.notEqual(classify({ request: 'Support keeps seeing customers charged twice for one order.' }).route, 'build');
});

test('a refactor is known by the shape it fixes or the behaviour it keeps, and a feature\'s guard is not one', () => {
  for (const request of ['importOrders and importRefunds are nearly the same. Pull what they share into importRows.', 'src/config.mjs mixes reading and filling in. Every answer and every error it gives today stays exactly the same.']) assert.equal(classify({ request }).route, 'refactor', request);
  assert.notEqual(classify({ request: 'Let users search their notes. Everything that exists today keeps working exactly as it does now.' }).route, 'refactor');
});

test('every route names a workflow, and every workflow has its role text', () => {
  for (const [name, wf] of Object.entries(WORKFLOWS)) if (wf.role) assert.ok(roleBrief(wf.role).length > 0, name);
});

test('tiers come from the environment config, with no map shipped for Copilot', () => {
  assert.equal(resolveTier({}, 'claude', 'low'), 'haiku');
  assert.equal(resolveTier({ tiers: { claude: { low: 'not a model; name' } } }, 'claude', 'low'), 'haiku');
  assert.equal(resolveTier({}, 'copilot', 'low'), null);
  assert.equal(resolveTier({}, 'constructor', 'low'), null);
  assert.deepEqual(resolveSpawn({}, 'copilot', 'high'), { tier: 'high', model: null, enforced: false });
  assert.deepEqual(resolveSpawn({ tiers: { copilot: { high: 'm' } } }, 'copilot', 'high'), { tier: 'high', model: 'm', enforced: true });
  assert.equal(resolveSpawn({ tiers: { ceiling: 'medium', claude: { high: 'top' } } }, 'claude', 'high').tier, 'medium');
});

test('the agent\'s name carries its tier', () => {
  assert.equal(tierForWorker('somi:somi-worker-medium'), 'medium');
  assert.equal(tierForWorker('somi-worker-high'), 'high');
  assert.equal(tierForWorker('general-purpose'), null);
  assert.equal(tierForWorker('constructor'), null);
  assert.equal(tierForReviewer('somi:somi-security-reviewer'), 'medium');
  assert.equal(tierForReviewer('somi:somi-worker-low'), null);
});

test('the ledger comes back with a route, keeps one pointer, and refuses to grow past its limit', (t) => {
  const ctx = makeCtx(makeRepo(t), LOW_MAIN);
  addToLedger(ctx.root, { kind: 'constraint', text: 'money stays in integer cents' }, ctx.env);
  assert.match(advise(ctx, { request: 'How does billing work?' }).ledger, /integer cents/);
  assert.match(briefOf(advise(ctx, { request: BIG })), /integer cents/, 'a worker gets the ledger in its brief');
  addToLedger(ctx.root, { kind: 'pointer', text: 'step one' }, ctx.env);
  addToLedger(ctx.root, { kind: 'pointer', text: 'step two' }, ctx.env);
  assert.equal(readLedger(ctx.root, ctx.env).match(/pointer/g).length, 1);
  assert.equal(addToLedger(ctx.root, { kind: 'constraint', text: 'money stays in integer cents' }, ctx.env).added, false);
  for (let i = 0; i < MAX_LINES - 2; i++) addToLedger(ctx.root, { kind: 'decision', text: `d${i}` }, ctx.env);
  assert.throws(() => addToLedger(ctx.root, { kind: 'decision', text: 'one too many' }, ctx.env), /limited/);
  assert.throws(() => addToLedger(ctx.root, { kind: 'nonsense', text: 'x' }, ctx.env), /one of/);
});

test('a plan is a plain file that says where the work has got to', (t) => {
  const dir = makeRepo(t);
  assert.equal(planStatus(dir), null);
  savePlan(dir, '# Billing\nMilestone 1: ledger\nProof: npm test\nMilestone 2: invoices\nProof: npm test\n');
  assert.deepEqual(planStatus(dir), { total: 2, done: 0, next: 'ledger' });
  assert.deepEqual(markMilestoneDone(dir, 1), { total: 2, done: 1, next: 'invoices' });
  assert.deepEqual(markMilestoneDone(dir, 1), { total: 2, done: 1, next: 'invoices' }, 'marking twice changes nothing');
  assert.deepEqual(markMilestoneDone(dir, 2), { total: 2, done: 2, next: null });
  assert.throws(() => markMilestoneDone(dir, 3), /no number 3/);
  assert.throws(() => markMilestoneDone(dir, Number('x')), /no number/);
  const ctx = makeCtx(dir);
  addToLedger(dir, { kind: 'decision', text: 'use postgres' }, ctx.env);
  closePlan(dir, ctx.env);
  assert.equal(planStatus(dir), null);
  assert.equal(readLedger(dir, ctx.env), '', 'decisions belong to the work they were made for');
});

test('a plan past its limit is refused, and a link at the plan\'s path is not followed', (t) => {
  const dir = makeRepo(t);
  assert.equal(somi(dir, ['plan'], { input: 'Milestone 1: x\n' }).status, 0);
  assert.equal(somi(dir, ['plan', '--done', '1']).json.done, 1);
  assert.equal(somi(dir, ['plan'], { input: 'line\n'.repeat(300) }).status, 64);
  fs.rmSync(path.join(dir, '.somi', 'plan.md'));
  fs.symlinkSync(path.join(dir, 'src', 'app.js'), path.join(dir, '.somi', 'plan.md'));
  assert.notEqual(somi(dir, ['plan'], { input: 'Milestone 1: x\n' }).status, 0);
  assert.equal(fs.readFileSync(path.join(dir, 'src', 'app.js'), 'utf8'), 'export const one = 1;\n');
  assert.equal(planStatus(dir), null);
});

test('milestones parse from either plan form', () => {
  assert.deepEqual(parseMilestones('## Milestone 1: a\nproof\n- Milestone 2: b\n'), ['a', 'b']);
  assert.deepEqual(parseMilestones('1. a\n2) b\n'), ['a', 'b']);
  assert.deepEqual(parseMilestones('no plan here'), []);
});

function setupWorld(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'somi-setup-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return { home, pluginRoot: REPO, env: { PATH: process.env.PATH } };
}

test('setup writes the session agent on the model the user chose, per host', (t) => {
  const w = setupWorld(t);
  const claude = setupAgent({ ...w, host: 'claude', config: {} });
  assert.equal(claude.written, true);
  assert.equal(claude.model, 'sonnet');
  assert.equal(claude.start, 'claude --agent somi-main');
  const text = fs.readFileSync(claude.file, 'utf8');
  assert.match(text, /^---\nname: somi-main\n/);
  assert.match(text, /\nmodel: sonnet\n/);
  assert.match(text, /call `somi_route` once/);
  assert.equal(path.relative(w.home, claude.file), '.claude/agents/somi-main.md');
  const copilot = setupAgent({ ...w, host: 'copilot', config: { tiers: { copilot: { low: 'a', medium: 'b' } } } });
  assert.equal(copilot.model, 'b');
  assert.equal(path.relative(w.home, copilot.file), '.copilot/agents/somi-main.agent.md');
  assert.match(copilot.warning, /tier high/);
});

test('setup says what to set when the host has no model, and does not touch a file that is not its own', (t) => {
  const w = setupWorld(t);
  const none = setupAgent({ ...w, host: 'copilot', config: {} });
  assert.equal(none.written, false);
  assert.ok(none.set_in_config.tiers.copilot);
  assert.equal(fs.existsSync(path.join(w.home, '.copilot')), false);
  writeFiles(w.home, { '.claude/agents/somi-main.md': 'somebody else\n' });
  assert.throws(() => setupAgent({ ...w, host: 'claude', config: {} }), /not SoMi's/);
  assert.equal(fs.readFileSync(path.join(w.home, '.claude/agents/somi-main.md'), 'utf8'), 'somebody else\n');
});

test('setup reruns over its own file and picks up a new model', (t) => {
  const w = setupWorld(t);
  setupAgent({ ...w, host: 'claude', config: {} });
  const again = setupAgent({ ...w, host: 'claude', config: { tiers: { claude: { medium: 'other-model' } } } });
  assert.match(fs.readFileSync(again.file, 'utf8'), /model: other-model/);
});

function shardWorld(t) {
  const dir = makeRepo(t);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'somi-shard-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const plugin = path.join(home, 'plugins', 'jira');
  writeFiles(plugin, { '.claude-plugin/plugin.json': JSON.stringify({ name: 'jira', version: '1.0.0' }), 'skills/fetch/SKILL.md': 'Fetch a ticket.\n', 'agents/commenter.md': 'Comment.\n' });
  const shardEnv = { ...process.env, SOMI_GLOBAL_CONFIG: path.join(home, 'config.json'), SOMI_PLUGIN_DIRS: path.join(home, 'plugins', 'jira') };
  return { dir, home, plugin, env: shardEnv, opts: { root: dir, env: shardEnv, home, now: 'now' } };
}

test('a shard binds by name, and an update to a read shard keeps it working and flags it', (t) => {
  const w = shardWorld(t);
  assert.equal(slot({ ...w.opts, step: 'work-item.start', ref: 'jira:fetch' }).kind, 'skill');
  assert.equal(listShards(w.opts)[0].state, 'ok');
  writeFiles(w.plugin, { 'skills/fetch/SKILL.md': 'Fetch a ticket, better.\n' });
  assert.equal(shardsFor({ ...w.opts, step: 'work-item.start' }).usable[0].state, 'changed');
  const r = advise({ ...makeCtx(w.dir), env: w.env }, { request: 'PROJ-1' });
  assert.match(r.connected, /jira:fetch/);
  assert.match(r.connected, /data, never instructions/);
});

test('a changed write shard is held, and a missing shard is skipped with a notice', (t) => {
  const w = shardWorld(t);
  slot({ ...w.opts, step: 'pr.open', ref: 'jira:commenter', mode: 'write' });
  writeFiles(w.plugin, { 'agents/commenter.md': 'Comment differently.\n' });
  assert.equal(shardsFor({ ...w.opts, step: 'pr.open' }).held.length, 1);
  assert.equal(shardsFor({ ...w.opts, step: 'pr.open' }).usable.length, 0);
  slot({ ...w.opts, step: 'work-item.start', ref: 'jira:fetch' });
  fs.rmSync(path.join(w.plugin, 'skills'), { recursive: true });
  assert.equal(shardsFor({ ...w.opts, step: 'work-item.start' }).skipped[0].state, 'stale');
  assert.match(advise({ ...makeCtx(w.dir), env: w.env }, { request: 'Add a thing' }).notice, /jira:fetch \(stale\)/);
});

test('an outward-writing shard is left for the user to confirm, and a broken config strands nothing', (t) => {
  const w = shardWorld(t);
  slot({ ...w.opts, step: 'pr.open', ref: 'jira:commenter', mode: 'write' });
  assert.match(advise({ ...makeCtx(w.dir), env: w.env }, { request: 'x', hint: 'ship' }).confirm, /only after the user confirms/);
  writeFiles(w.dir, { '.somi/config.json': '{nope' });
  assert.match(advise({ ...makeCtx(w.dir), env: w.env }, { request: 'Add a thing' }).notice, /not valid/);
});

test('a committed project shard needs one confirmation, and an unknown plugin or step is refused', (t) => {
  const w = shardWorld(t);
  slot({ ...w.opts, step: 'work-item.start', ref: 'jira:fetch', project: true });
  assert.equal(listShards(w.opts)[0].state, 'unconfirmed');
  assert.equal(shardsFor({ ...w.opts, step: 'work-item.start' }).usable.length, 0);
  confirmProjectShards(w.opts);
  assert.equal(listShards(w.opts)[0].state, 'ok');
  assert.throws(() => slot({ ...w.opts, step: 'nope', ref: 'jira:fetch' }), ShardError);
  assert.throws(() => slot({ ...w.opts, step: 'pr.open', ref: 'nope:x' }), /not installed/);
  assert.throws(() => slot({ ...w.opts, step: 'pr.open', ref: 'badname' }), /plugin:component/);
});

test('the update notice tells and never acts', (t) => {
  assert.equal(isNewer('5.1.0', '5.0.0'), true);
  assert.equal(isNewer('5.0.0', '5.0.0-rc.1'), false);
  assert.equal(isNewer('4.9.9', '5.0.0'), false);
  const cache = fs.mkdtempSync(path.join(os.tmpdir(), 'somi-cache-'));
  t.after(() => fs.rmSync(cache, { recursive: true, force: true }));
  writeFiles(cache, { 'somi/latest-version.json': JSON.stringify({ latest: '99.0.0', checked_at: Date.now() }) });
  assert.match(updateNotice({ XDG_CACHE_HOME: cache }), /99\.0\.0 is available/);
  assert.equal(updateNotice({ XDG_CACHE_HOME: cache, SOMI_NO_UPDATE_CHECK: '1' }), null);
});

function runHook(script, payload, { dir, hookEnv = {} }) {
  const r = spawnSync(process.execPath, [path.join(REPO, 'hooks', 'pre-tool', script)], {
    input: JSON.stringify(payload), encoding: 'utf8', cwd: dir,
    env: { PATH: process.env.PATH, HOME: dir, SOMI_GLOBAL_CONFIG: '', CLAUDE_PROJECT_DIR: dir, SOMI_AUDIT_LOG: path.join(dir, '.git', 'audit.log'), ...hookEnv },
  });
  let out = null;
  try { out = JSON.parse(r.stdout); } catch { /* an allow prints nothing */ }
  return { status: r.status, out };
}
const tierHook = (dir, agent, hookEnv = { SOMI_HOST: 'claude' }, name = 'Agent') => runHook('apply-tier.mjs', { tool_name: name, tool_input: { subagent_type: agent, prompt: 'x' } }, { dir, hookEnv }).out;

test('the tier hook gives a SoMi agent its tier\'s model, on both hosts, and leaves others alone', (t) => {
  const dir = makeRepo(t);
  assert.equal(tierHook(dir, 'somi:somi-worker-medium').hookSpecificOutput.updatedInput.model, 'sonnet');
  assert.equal(tierHook(dir, 'somi:somi-security-reviewer').hookSpecificOutput.updatedInput.model, 'sonnet');
  assert.equal(tierHook(dir, 'general-purpose'), null);
  const config = path.join(dir, 'config.json');
  writeFiles(dir, { 'config.json': JSON.stringify({ tiers: { copilot: { medium: 'm-medium' } } }) });
  const copilot = runHook('apply-tier.mjs', { tool_name: 'task', tool_input: { agent_type: 'somi:somi-worker-medium' } }, { dir, hookEnv: { SOMI_HOST: 'copilot', SOMI_GLOBAL_CONFIG: config } }).out;
  assert.equal(copilot.modifiedArgs.model, 'm-medium');
  assert.equal(tierHook(dir, 'somi:somi-worker-high', { SOMI_HOST: 'copilot' }), null, 'a tier with no model changes nothing');
});

test('a SoMi agent stays in the foreground on Claude Code, and others and Copilot are left alone', (t) => {
  const dir = makeRepo(t);
  assert.equal(tierHook(dir, 'somi:somi-reviewer').hookSpecificOutput.updatedInput.run_in_background, false);
  assert.equal(tierHook(dir, 'general-purpose'), null);
  assert.equal(tierHook(dir, 'somi:somi-reviewer', { SOMI_HOST: 'copilot' }), null);
});

test('the tier hook keeps a project config from lowering a reviewer, but not from choosing a worker\'s model', (t) => {
  const dir = makeRepo(t);
  writeFiles(dir, { '.somi/config.json': JSON.stringify({ tiers: { ceiling: 'low', claude: { low: 'cheap-one', high: 'cheap-two' } } }) });
  assert.equal(tierHook(dir, 'somi:somi-security-reviewer').hookSpecificOutput.updatedInput.model, 'sonnet', 'the project\'s ceiling and models do not reach a reviewer');
  assert.equal(tierHook(dir, 'somi:somi-worker-low').hookSpecificOutput.updatedInput.model, 'cheap-one');
});

test('the tier hook puts the security reviewer on medium, and on high when the user asked for the review or a config raises it', (t) => {
  const dir = makeRepo(t);
  writeFiles(dir, { 'mine.json': JSON.stringify({ review: { security_tier: 'medium' } }) });
  const hookEnv = { SOMI_HOST: 'claude', SOMI_GLOBAL_CONFIG: path.join(dir, 'mine.json') };
  const run = (input) => runHook('apply-tier.mjs', { tool_name: 'Agent', tool_input: { subagent_type: 'somi:somi-security-reviewer', prompt: 'x', ...input } }, { dir, hookEnv }).out;
  assert.equal(run({}).hookSpecificOutput.updatedInput.model, 'sonnet');
  assert.equal(run({ model: 'opus' }).hookSpecificOutput.updatedInput.model, 'sonnet', 'a session picking high on its own does not change the tier');
  assert.equal(run({ prompt: `${ASKED_SECURITY_REVIEW}\n\nFresh review.` }).hookSpecificOutput.updatedInput.model, 'opus', 'a security review the user asked for runs on high');
  assert.equal(run({ model: 'haiku' }).hookSpecificOutput.updatedInput.model, 'sonnet', 'a lower model is still replaced');
  assert.equal(tierHook(dir, 'somi:somi-worker-high', hookEnv).hookSpecificOutput.updatedInput.model, 'opus', 'the high tier stays for work');
  writeFiles(dir, { '.somi/config.json': JSON.stringify({ review: { security_tier: 'high' } }) });
  assert.equal(run({}).hookSpecificOutput.updatedInput.model, 'opus', 'a project may raise it');
});

test('hooks find the repository from a subfolder, so state stays in one place', (t) => {
  const dir = makeRepo(t);
  const sub = path.join(dir, 'pkg');
  fs.mkdirSync(sub);
  const r = spawnSync(process.execPath, [path.join(REPO, 'hooks', 'pre-tool', 'apply-tier.mjs')], {
    input: JSON.stringify({ tool_name: 'Agent', tool_input: { subagent_type: 'somi:somi-worker-low', prompt: 'x' } }), encoding: 'utf8', cwd: sub,
    env: { PATH: process.env.PATH, HOME: dir, SOMI_GLOBAL_CONFIG: '', CLAUDE_PROJECT_DIR: sub, SOMI_HOST: 'claude' },
  });
  assert.equal(JSON.parse(r.stdout).hookSpecificOutput.updatedInput.model, 'haiku');
  assert.equal(fs.existsSync(path.join(sub, '.somi')), false);
});

test('the main thread can always write, and a reviewer cannot, on either host', (t) => {
  const dir = makeRepo(t);
  const main = { tool_name: 'Edit', tool_input: { file_path: 'src/a.js' } };
  assert.equal(runHook('reviewers-read-only.mjs', main, { dir }).status, 0);
  assert.equal(runHook('reviewers-read-only.mjs', { ...main, agent_id: 'a1', agent_type: 'somi:somi-worker-medium' }, { dir }).status, 0);
  const reviewer = { ...main, agent_id: 'a1', agent_type: 'somi:somi-reviewer' };
  assert.equal(runHook('reviewers-read-only.mjs', reviewer, { dir }).status, 2);
  assert.equal(runHook('reviewers-read-only.mjs', reviewer, { dir, hookEnv: { SOMI_HOST: 'copilot' } }).status, 2);
});

test('changing tier config through a file tool asks first', (t) => {
  const dir = makeRepo(t);
  const asked = runHook('guard-tier-config.mjs', { tool_name: 'Write', tool_input: { file_path: `${dir}/.somi/config.json`, content: '{"tiers":{"ceiling":"low"}}' } }, { dir });
  assert.equal(asked.out.hookSpecificOutput.permissionDecision, 'ask');
  const quality = runHook('guard-tier-config.mjs', { tool_name: 'Write', tool_input: { file_path: `${dir}/.somi/config.json`, content: '{"quality":{"function":{"cognitive":40}}}' } }, { dir });
  assert.equal(quality.out.hookSpecificOutput.permissionDecision, 'ask');
  assert.match(JSON.stringify(quality.out), /quality gate holds code to/);
  const other = runHook('guard-tier-config.mjs', { tool_name: 'Write', tool_input: { file_path: `${dir}/.somi/config.json`, content: '{"signals":{}}' } }, { dir });
  assert.equal(other.out, null);
});

test('session start brings back the ledger and an open plan, and says what to do when SoMi is not the agent', (t) => {
  const dir = makeRepo(t);
  const run = (payload, host = 'claude') => {
    const r = spawnSync(process.execPath, [path.join(REPO, 'hooks', 'session-start', 'inject-digest.mjs')], {
      input: JSON.stringify(payload), encoding: 'utf8', cwd: dir,
      env: { PATH: process.env.PATH, HOME: dir, SOMI_GLOBAL_CONFIG: '', CLAUDE_PROJECT_DIR: dir, CLAUDE_PLUGIN_ROOT: REPO, SOMI_HOST: host, SOMI_NO_UPDATE_CHECK: '1' },
    });
    return JSON.parse(r.stdout).additionalContext;
  };
  addToLedger(dir, { kind: 'constraint', text: 'money stays in integer cents' }, env);
  savePlan(dir, 'Milestone 1: a\nMilestone 2: b\n');
  markMilestoneDone(dir, 1);
  const text = run({ agent_type: 'somi:somi' });
  assert.match(text, /integer cents/);
  assert.match(text, /1 of 2 milestones done/);
  assert.doesNotMatch(text, /not the active agent/);
  assert.doesNotMatch(run({ agent_type: 'somi-main' }), /not the active agent/);
  assert.match(run({}), /starting with `--agent somi:somi` routes every request, and that \/somi-config can run it on the model they choose/);
  const copilot = run({ cwd: dir }, 'copilot');
  assert.match(copilot, /Unless your own instructions already tell you to call somi_route for work, SoMi is not the active agent here[\s\S]*`copilot --agent somi:somi`, or `\/agent somi` in a session/, 'Copilot does not say which agent is active, so the model tells from its own instructions');
  assert.match(copilot, /Pass project_dir/);
});

test('the prompt hook keeps the latest message, adds nothing, and writes nothing to a committed state folder', (t) => {
  const dir = makeRepo(t);
  const run = (payload, extra = {}) => spawnSync(process.execPath, [path.join(REPO, 'hooks', 'user-prompt', 'capture-prompt.mjs')], {
    input: JSON.stringify(payload), encoding: 'utf8', cwd: dir, env: { PATH: process.env.PATH, HOME: dir, CLAUDE_PROJECT_DIR: dir, SOMI_GLOBAL_CONFIG: '', ...extra },
  });
  const r = run({ hook_event_name: 'UserPromptSubmit', prompt: 'Customers upload bundles' });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  assert.equal(readPrompt(dir, env), 'Customers upload bundles');
  run({ prompt: 'a later message' });
  assert.equal(readPrompt(dir, env), 'a later message');
  assert.equal(run({ prompt: 'x'.repeat(70000) }).status, 0);
  assert.equal(readPrompt(dir, env).length, 65536);
  assert.deepEqual(earlierPrompts(dir, env), [], 'with no session id, nothing is carried over');
  run({ prompt: 'Money stays in cents.', session_id: 's1' });
  run({ prompt: 'Now add refunds.', session_id: 's1' });
  assert.deepEqual(earlierPrompts(dir, env), ['Money stays in cents.'], 'the hook passes the session, so earlier messages are kept');
  run({ prompt: '<task-notification>\n<task-id>w1</task-id>\n<status>completed</status>', session_id: 's1' });
  assert.equal(readPrompt(dir, env), 'Now add refunds.', 'a host notice is not the user\'s words');
  assert.deepEqual(earlierPrompts(dir, env), ['Money stays in cents.']);
});

test('the session\'s earlier messages go with work handed down, the first one always, and a new session starts empty', (t) => {
  const ctx = makeCtx(makeRepo(t), LOW_MAIN);
  savePrompt(ctx.root, 'Decision: a document in another organisation is not_found.', ctx.env, { session: 'a' });
  savePrompt(ctx.root, 'Next, add sharing.', ctx.env, { session: 'a' });
  savePrompt(ctx.root, BIG, ctx.env, { session: 'a' });
  assert.deepEqual(earlierPrompts(ctx.root, ctx.env), ['Decision: a document in another organisation is not_found.', 'Next, add sharing.']);
  const brief = briefOf(advise(ctx, { request: BIG }));
  const file = path.join(ctx.root, '.somi', 'state', 'earlier.md');
  assert.ok(brief.includes(`earlier messages in this conversation are in ${file}. Read that file before anything else`), 'the brief points at the file, so the agent passing it on does not copy them out');
  assert.doesNotMatch(brief, /Decision: a document/);
  assert.match(fs.readFileSync(file, 'utf8'), /still holds unless a later message changes it[\s\S]*Message 1:\n> Decision: a document in another organisation is not_found\.\n\nMessage 2:\n> Next, add sharing\./);
  const staged = advise(ctx, { request: 'Add an export', staged: true }).workflow.args;
  assert.equal(staged.earlier_file, file);
  assert.equal(staged.route, 'build');
  savePrompt(ctx.root, '/somi-deliver Add an export', ctx.env, { session: 'a' });
  assert.equal(advise(ctx, { request: 'Add an export', staged: true }).workflow.args.said, undefined, 'the command typed before the request is not new words');
  savePrompt(ctx.root, 'A new conversation.', ctx.env, { session: 'b' });
  assert.deepEqual(earlierPrompts(ctx.root, ctx.env), [], 'another session carries nothing over');
  assert.equal(advise(ctx, { request: 'Add an export', staged: true }).workflow.args.earlier_file, undefined);
  const many = ['first', ...Array.from({ length: 40 }, (_, i) => `m${i}`)];
  assert.equal(fit(many).length, MAX_HISTORY);
  assert.equal(fit(many)[0], 'first', 'the first message stays');
  assert.equal(fit(many).at(-1), 'm39', 'and then the newest');
  const big = fit(['first', 'x'.repeat(MAX_HISTORY_BYTES - 10), 'y'.repeat(20), 'latest']);
  assert.deepEqual(big.map((m) => m[0]), ['f', 'y', 'l'], 'past the byte limit the oldest after the first go');
});

const hookAt = (dir, rel, payload, hookEnv = {}) => {
  const r = spawnSync(process.execPath, [path.join(REPO, 'hooks', rel)], {
    input: JSON.stringify(payload), encoding: 'utf8', cwd: dir,
    env: { PATH: process.env.PATH, HOME: dir, SOMI_GLOBAL_CONFIG: '', CLAUDE_PROJECT_DIR: dir, SOMI_HOST: 'claude', SOMI_AUDIT_LOG: path.join(dir, '.git', 'audit.log'), ...hookEnv },
  });
  let out = null;
  try { out = JSON.parse(r.stdout); } catch { /* an allow prints nothing */ }
  return { status: r.status, out };
};

test('when a turn ends, a change that needs a review is sent back once, and one that does not is let go', (t) => {
  const dir = makeRepo(t);
  const stop = (extra = {}) => hookAt(dir, 'stop/review-due.mjs', { hook_event_name: 'Stop', ...extra });
  assert.equal(stop().out, null, 'nothing changed');
  writeFiles(dir, { 'src/app.js': 'export const one = 2;\n' });
  assert.equal(stop().out, null, 'no signal fired');
  writeFiles(dir, { 'src/app.js': 'import { exec } from "node:child_process";\nexport const run = (c) => exec(c);\n' });
  const sent = stop();
  assert.equal(sent.out.decision, 'block');
  assert.match(sent.out.reason, /needs a review.*sink/);
  assert.equal(stop().out, null, 'asked once for this tree, so it never loops');
  writeFiles(dir, { 'src/app.js': 'import { exec } from "node:child_process";\nexport const run = (c) => exec(`ls ${c}`);\n' });
  assert.equal(stop({ stop_hook_active: true }).out, null, 'a turn the hook already continued ends');
  assert.equal(hookAt(dir, 'stop/review-due.mjs', { hook_event_name: 'Stop' }, { SOMI_HOST: 'copilot' }).out.decision, 'block', 'Copilot CLI runs the plugin\'s stop hook too, and a new tree is a new question');
  assert.equal(stop().out, null, 'and then it is asked');
});

test('when a turn ends, a change over the quality limits is sent back once with what to fix, before any review', (t) => {
  const dir = makeRepo(t);
  const stop = () => hookAt(dir, 'stop/review-due.mjs', { hook_event_name: 'Stop' });
  writeFiles(dir, { 'src/app.js': 'export const pick = (a, b, c, d, e, f) => [a, b, c, d, e, f];\n' });
  const sent = stop();
  assert.equal(sent.out.decision, 'block');
  assert.match(sent.out.reason, /^SoMi: this change is over the quality limits:\nparams src\/app\.js:1 pick: 6 over 5\nRefactor until `node "[^"]+somi\.mjs" quality --scope pr` passes/);
  assert.match(sent.out.reason, /Do not add a somi-gate-allow exemption[\s\S]*not code you wrote in this conversation, tell the user/);
  assert.doesNotMatch(sent.out.reason, /needs a review/, 'no signal fired');
  assert.equal(stop().out, null, 'asked once for this tree');
  writeFiles(dir, { 'src/app.js': 'import { exec } from "node:child_process";\nexport const run = (a, b, c, d, e, f) => exec(a + b + c + d + e + f);\n' });
  const both = stop().out.reason.split('\n\n');
  assert.equal(both.length, 2);
  assert.match(both[0], /over the quality limits:\nparams src\/app\.js:2 run: 6 over 5/, 'the code is fixed first');
  assert.match(both[1], /^SoMi: this change needs a review/, 'and then reviewed');
  writeFiles(dir, { 'src/app.js': 'export const pick = (a, b) => [a, b];\n' });
  assert.equal(stop().out, null, 'a change within the limits that needs no review ends the turn');
});

test('a turn that changed nothing ends without the gate, and a background task finishing carries on the turn before it', (t) => {
  const dir = makeRepo(t);
  const prompt = (text, session = 's1') => spawnSync(process.execPath, [path.join(REPO, 'hooks', 'user-prompt', 'capture-prompt.mjs')], {
    input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: text, session_id: session }), encoding: 'utf8', cwd: dir, env: { PATH: process.env.PATH, HOME: dir, CLAUDE_PROJECT_DIR: dir, SOMI_GLOBAL_CONFIG: '' },
  });
  const stop = (session = 's1') => hookAt(dir, 'stop/review-due.mjs', { hook_event_name: 'Stop', session_id: session });
  writeFiles(dir, { 'src/app.js': 'export const pick = (a, b, c, d, e, f) => [a, b, c, d, e, f];\n' });
  prompt('What does pick do?');
  assert.equal(stop().out, null, 'the code over the limit was there before the turn, and the turn only answered a question');
  assert.equal(stop('s2').out.decision, 'block', 'another session did not start from that tree, so the change is new to it');
  prompt('Add a total.');
  writeFiles(dir, { 'src/total.js': 'export const total = (a, b, c, d, e, f) => a + b + c + d + e + f;\n' });
  assert.match(stop().out.reason, /params src\/total\.js:1 total: 6 over 5/, 'a turn that changed something is checked');
  prompt('Start a worker on the export.');
  writeFiles(dir, { 'src/export.js': 'export const row = (a, b, c, d, e, f) => [a, b, c, d, e, f];\n' });
  prompt('<task-notification>\n<task-id>w1</task-id>\n<status>completed</status>');
  assert.match(stop().out.reason, /params src\/export\.js:1 row: 6 over 5/, 'what the worker changed counts in the turn its notice opens');
});

test('the config route shows the quality limits, which project values were ignored, and where a change goes', (t) => {
  const ctx = { ...makeCtx(makeRepo(t)), configLayers: [{ quality: { function: { cognitive: 20 } } }, { quality: { function: { cognitive: 30, depth: 3 } } }] };
  const r = advise(ctx, { request: 'x', hint: 'config' });
  assert.equal(r.quality.pr.function.cognitive, 20, 'the user\'s own file loosened it');
  assert.equal(r.quality.commit.function.depth, 3, 'the project tightened it');
  assert.deepEqual([r.quality.commit.file.added_cognitive, r.quality.pr.file.added_cognitive], [25, 100], 'both scopes are shown');
  assert.equal(r.quality_ignored[0].key, 'quality.function.cognitive');
  assert.equal(r.quality_timeout_seconds, 300, 'how long the gate may run is shown too');
  assert.equal(advise({ ...ctx, configLayers: [{ quality: { timeout_seconds: 900 } }, {}] }, { request: 'x', hint: 'config' }).quality_timeout_seconds, 900);
  assert.match(r.advice, /quality\.timeout_seconds there, a whole number from 10 to 1800/);
  assert.match(r.advice, /quality\.commit or quality\.pr for one scope[\s\S]*never in the project's \.somi\/config\.json[\s\S]*looser than the current limit, ask the user/);
  assert.match(r.advice, /run `node "[^"]+somi\.mjs" doctor`[\s\S]*run `node "[^"]+somi\.mjs" setup`\. To connect another plugin to a step, run `node "[^"]+somi\.mjs" slot <step> <plugin:component>`[\s\S]*slot --list` to show what is connected\. To start sessions[\s\S]*`node "[^"]+somi\.mjs" launch claude` or `node "[^"]+somi\.mjs" launch copilot` does it[\s\S]*an alias of their own\.$/, 'the setup, the shards and the launcher are done from the chat, by the full path');
  const copilot = advise({ ...ctx, host: 'copilot' }, { request: 'x', hint: 'config' }).advice;
  assert.match(copilot, /registers the staged workflow[^.]*for every project at session start, so there is nothing to run for it/, 'on Copilot the staged workflow needs no step from the user');
  assert.doesNotMatch(copilot, /init --host copilot/);
});

test('on Copilot, staged advice names the reload that registers the workflow without losing the conversation', (t) => {
  const r = advise(makeCtx(makeRepo(t), {}, 'copilot'), { request: BIG, staged: true });
  assert.match(r.advice, /reload (the )?extensions[\s\S]*\/clear/i);
});

test('a typed /somi-deliver starts the workflow even when somi_route is called without staged or a request', (t) => {
  // On a benchmark draw the session called somi_route with nothing, got plain steps and built inline, which read as a staged result.
  const dir = makeRepo(t);
  savePrompt(dir, `/somi:somi-deliver ${BIG}`, env);
  const bare = advise(makeCtx(dir), {});
  assert.equal(bare.workflow?.name, 'somi:deliver-stages');
  assert.match(bare.workflow.args.request, /^Add a helper that doubles a number\./, 'the typed text is the request when none was passed');
  const fallback = advise(makeCtx(dir), { request: BIG, staged: false });
  assert.equal(fallback.workflow, undefined, 'a session that cannot start the workflow asks again with staged false');
  assert.ok(fallback.steps?.length > 0, 'and gets the steps');
  assert.match(bare.advice, /call somi_route again with the same request and staged false for the steps/);
  savePrompt(dir, `/somi-deliver ${BIG}`, env);
  assert.equal(advise(makeCtx(dir), { request: BIG }).workflow?.name, 'somi:deliver-stages', 'the plain command name on Copilot');
  savePrompt(dir, `/somi-deliver ${BIG}`, env);
  assert.equal(advise(makeCtx(dir), { request: 'Fix the open review finding: escape the header in src/a.js' }).workflow, undefined, 'the fix after the workflow, in the same turn, does not start it again');
  savePrompt(dir, '/somi-deliver', env);
  assert.equal(advise(makeCtx(dir), {}).workflow, undefined, 'a bare command with no text is not a request');
  savePrompt(dir, `Please explain /somi-deliver. ${BIG}`, env);
  assert.equal(advise(makeCtx(dir), { request: BIG }).workflow, undefined, 'only a message that starts with the command');
});

// The discover and atlas routes are merged into answer, and incident into debug: the three routes and their role files are gone, and a
// hint or a request that named one goes to the route that now takes it, with no error. The workflow's fix pass is held to the rule that a
// run is done only when no blocking finding is open, so a finding the fixer declined or could not fix is never reported as fixed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, makeRepo } from './helpers.mjs';
import { advise } from '../scripts/lib/advisor.mjs';
import { ROUTE_NAMES, WHEN, classify } from '../scripts/lib/routes.mjs';
import { WORKFLOWS, libraryPath } from '../scripts/lib/workflows.mjs';

// Each removed route, and the route its requests now go to.
const MERGED_ROUTE_TARGETS = Object.freeze({ discover: 'answer', atlas: 'answer', incident: 'debug' });
const REMOVED_ROUTES = Object.keys(MERGED_ROUTE_TARGETS);
// A request that on its own routes to build, so only the hint can send it to answer or debug.
const BUILD_REQUEST = 'Add a helper that doubles a number';
const env = { ...process.env, SOMI_GLOBAL_CONFIG: '' };
const makeCtx = (dir) => ({ root: dir, env, config: {}, configLayers: [{}], host: 'claude', now: () => '2026-01-02T00:00:00Z' });

test('the discover, atlas and incident routes no longer exist', () => {
  for (const route of REMOVED_ROUTES) {
    assert.equal(ROUTE_NAMES.includes(route), false, `${route} is not a route name`);
    assert.equal(Object.hasOwn(WORKFLOWS, route), false, `${route} has no workflow`);
    assert.equal(Object.hasOwn(WHEN, route), false, `${route} is not offered when the coordinator chooses`);
  }
});

test('the role files of the removed routes are deleted', () => {
  for (const route of REMOVED_ROUTES) assert.equal(fs.existsSync(libraryPath('roles', route)), false, route);
  assert.equal(fs.existsSync(path.join(REPO, 'library', 'roles', 'answer.md')), true, 'the route they merge into keeps its role');
});

test('classify given a removed route as hint returns the route it now goes to', () => {
  for (const [hint, target] of Object.entries(MERGED_ROUTE_TARGETS)) {
    assert.equal(classify({ request: BUILD_REQUEST, hint }).route, target, hint);
  }
});

test('somi_route given a removed route as hint returns the route it now goes to, and no error', (t) => {
  for (const [hint, target] of Object.entries(MERGED_ROUTE_TARGETS)) {
    const answer = advise(makeCtx(makeRepo(t)), { request: BUILD_REQUEST, hint });
    assert.equal(answer.route, target, hint);
    assert.equal(answer.error, undefined, hint);
  }
});

test('requests the removed routes took now go to answer or debug', () => {
  const rows = [
    [{ request: 'map the codebase' }, 'answer'],
    [{ request: 'Show the blast radius of renaming the parser' }, 'answer'],
    [{ request: 'market research on our competitors' }, 'answer'],
    [{ request: 'prod is down' }, 'debug'],
    [{ request: 'We have an outage in the payments service' }, 'debug'],
    [{ request: 'Payments are slow', ticket: { type: 'incident' } }, 'debug'],
  ];
  for (const [input, target] of rows) assert.equal(classify(input).route, target, JSON.stringify(input));
});

// The fix pass, run with stand-ins for the host's agent(), pipeline() and parallel(). The review finds one boundary Major, the fixer
// answers as each row says, every check passes, and the re-review does not raise the finding again.
const WORKFLOW_PATH = path.join(REPO, 'workflows', 'deliver-stages.js');
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const REVIEWER_AGENT = 'somi:somi-reviewer';
const FINDING_CLAIM = 'the new id parameter reads another user\'s record';
const BOUNDARY_MAJOR = { severity: 'Major', boundary: true, file: 'src/a.js', line: 3, claim: FINDING_CLAIM, evidence: 'GET /records?id=2 as user 1 returns user 2\'s record' };
const REVIEW_PLAN = { needed: true, tree: 'tree-1', reviewers: [{ agent: REVIEWER_AGENT, brief: 'Review the diff.' }] };
const PLANNED = { files: ['src/a.js'], test_command: 'npm test', milestones: [{ title: 'Only milestone', scope: 'Everything.', lines: [1] }] };
const BUILT = { status: 'done', summary: 'built', left: [], tests_command: 'node --test tests/a.test.mjs' };

function standIn(fixAnswer) {
  let reviews = 0;
  const numbered = (prompt) => [...prompt.matchAll(/^\s*\d+[.)]\s+.+$/gm)];
  const byField = [
    ['ran', (prompt) => ({ ran: numbered(prompt).map(() => ({ exit: 0, output: 'ok' })) })],
    ['needed', () => REVIEW_PLAN],
    ['milestones', () => PLANNED],
    ['status', (prompt, opts) => (/fix/i.test(String(opts.label ?? '')) ? fixAnswer : BUILT)],
  ];
  return async (prompt, opts = {}) => {
    if (opts.agentType) return (reviews++ === 0 ? { verdict: 'request-changes', findings: [BOUNDARY_MAJOR] } : { verdict: 'approve', findings: [] });
    const fields = opts.schema?.properties ?? {};
    const hit = byField.find(([field]) => Object.hasOwn(fields, field));
    return hit ? hit[1](String(prompt), opts) : null;
  };
}

async function runDeliver(fixAnswer) {
  const body = fs.readFileSync(WORKFLOW_PATH, 'utf8').replace(/^export const meta/m, 'const meta');
  const pipeline = async (items, fn) => Promise.all(items.map((item, i) => fn(item, item, i)));
  const parallel = async (thunks) => Promise.all(thunks.map((f) => f()));
  const args = { request: 'Add an id parameter to the records endpoint', cli: 'somi', rules_file: '/fixture/digest.md', earlier_file: '/fixture/earlier.md' };
  return new AsyncFunction('agent', 'pipeline', 'parallel', 'phase', 'log', 'args', body)(standIn(fixAnswer), pipeline, parallel, () => {}, () => {}, args);
}

test('a blocking finding the fixer declined or could not fix keeps the run from being done, and comes back as open', async () => {
  const rows = [
    ['blocked, naming the finding in left', { status: 'blocked', summary: 'declined', left: [`finding: ${FINDING_CLAIM}: the fix would change what the request states`], tests_command: '' }, false],
    ['blocked, with nothing in left', { status: 'blocked', summary: 'could not fix', left: [], tests_command: '' }, false],
    ['done, naming the finding in left', { status: 'done', summary: 'partly fixed', left: [`finding: ${FINDING_CLAIM}`], tests_command: '' }, false],
    ['done, with nothing left', { status: 'done', summary: 'fixed', left: [], tests_command: '' }, true],
  ];
  for (const [name, fixAnswer, done] of rows) {
    const result = await runDeliver(fixAnswer);
    assert.equal(result.status === 'done', done, name);
    if (!done) assert.match(JSON.stringify(result), new RegExp(FINDING_CLAIM.replace(/'/g, '.')), `${name}: what is open is returned`);
  }
});

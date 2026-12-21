// The rule audit of 2026-12-17 (benchmarks/quality/records/audit-2026-12-17.md) applied to the gate: a rule it removed is no longer in
// the gate's code, so it is reported in no mode or scope; a rule it made advice is advice in every language, and one it kept failing
// still fails; hotspot, which it moved to the repo report, is reported there and not on a commit or a pull request; and a config written
// before the audit, which still sets a removed rule's limit, loads as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { qualityGate } from '../scripts/lib/quality/gate.mjs';
import { limitsFor, resolveLimits } from '../scripts/lib/quality/limits.mjs';
import { report } from '../scripts/lib/quality/findings.mjs';
import { repoQuality } from '../scripts/lib/quality/repo.mjs';
import { listFiles, snapshotTree } from '../scripts/lib/git-tree.mjs';
import { REPO, writeFiles } from './helpers.mjs';
import { auditDecisions } from './audit-record.mjs';

const CLOCK = '2031-01-01T00:00:00Z';
const ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, env: ENV, encoding: 'utf8' }).trim();
const times = (n, make) => Array.from({ length: n }, (_, i) => make(i));

const removed = () => [...auditDecisions()].filter(([, d]) => d.after === 'removed').map(([rule]) => rule);

test('the audit record removes rules and moves hotspot to the repo report', () => {
  assert.ok(removed().length >= 25, `the audit removed ${removed().length} rules`);
  assert.deepEqual(auditDecisions().get('hotspot'), { before: 'advice', after: 'repo' });
});

test('no rule the audit removed is named as a string in the gate\'s code, so none can be reported', () => {
  const dir = path.join(REPO, 'scripts', 'lib', 'quality');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.mjs'));
  for (const rule of removed()) {
    const quoted = new RegExp(`['"\`]${rule}['"\`]`);
    const holders = files.filter((f) => quoted.test(fs.readFileSync(path.join(dir, f), 'utf8')));
    assert.deepEqual(holders, [], `${rule} is still named in scripts/lib/quality`);
  }
});

// ------------------------------------------------------------------------------------------------- the moves to and from advice

// Where the gate puts a finding of a rule in a language, as the end-of-turn check and `somi quality` read it.
function placeOf(rule, language) {
  const ctx = { mode: 'project', violations: [], warnings: [] };
  report(ctx, { rule, file: 'x', line: 1, value: 1, limit: 0 }, language);
  return ctx.violations.length === 1 ? 'fails' : 'advice';
}
// Every language the gate scores, and a finding with none, as a change-wide rule has.
const LANGUAGES = [null, 'javascript', 'typescript', 'tsx', 'python', 'c-sharp', 'css'];
const placedAs = (place) => [...auditDecisions()].filter(([, d]) => d.after === place).map(([rule]) => rule);

test('every rule the audit made advice is advice in the gate, in every language', () => {
  const advice = placedAs('advice');
  assert.deepEqual(advice.sort(), ['css-compound', 'css-ids', 'css-important', 'module-state', 'query-name-writes']);
  for (const rule of advice) for (const language of LANGUAGES) assert.equal(placeOf(rule, language), 'advice', `${rule} in ${language ?? 'no language'}`);
});

// Python's cycle and C#'s class and interface limits were advice before the audit, by those languages' own calibration, and stay so.
test('every rule the audit kept failing still fails in JavaScript and TypeScript', () => {
  const fails = placedAs('fails');
  assert.ok(fails.length >= 15, `${fails.length} rules kept failing`);
  for (const rule of fails) for (const language of ['javascript', 'typescript', 'tsx']) assert.equal(placeOf(rule, language), 'fails', `${rule} in ${language}`);
});

// ------------------------------------------------------------------------------------------------------------ hotspot's scope

const data = (text) => `data ${Buffer.byteLength(text)}\n${text}\n`;
const jsValue = (i) => `export const v = ${i};\n`;
const nested = (k) => `export function f${k}(a, b, c, d) {\n  if (a) {\n    if (b) {\n      if (c) {\n        if (d) {\n          return 1;\n        }\n      }\n    }\n  }\n  return 0;\n}\n`;
// A file well over the file complexity limit at every level: 30 functions of cognitive complexity 10 each.
const complex = (rev, added = '') => `${times(30, nested).join('')}${added}// rev ${rev}\n`;
const ADDED = 'export function added(a, b) {\n  if (a) {\n    if (b) {\n      return 1;\n    }\n  }\n  return 0;\n}\n';
const filler = (k) => `src/filler${String(k).padStart(2, '0')}.js`;

// A repository where src/hot.js is complex and changed in 30 commits, and 20 filler modules in 3 each, built in one fast-import.
function hotRepo(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'somi-audit-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const commits = [
    { 'README.md': 'fixture\n', 'src/hot.js': complex(0), ...Object.fromEntries(times(20, (k) => [filler(k), jsValue(0)])) },
    ...times(30, (i) => ({ 'src/hot.js': complex(i + 1) })),
    ...times(60, (i) => ({ [filler(i % 20)]: jsValue(i + 1) })),
  ];
  const stream = commits.map((files, i) => `commit refs/heads/main\ncommitter f <f@example.invalid> ${1767225600 + i} +0000\n${data(`c${i}`)}`
    + Object.entries(files).map(([f, text]) => `M 100644 inline ${f}\n${data(text)}`).join('')).join('');
  git(dir, 'init', '-q', '-b', 'main');
  execFileSync('git', ['fast-import', '--quiet'], { cwd: dir, env: ENV, input: stream });
  git(dir, 'reset', '-q', '--hard', 'main');
  return dir;
}

test('hotspot is reported by the repo report, and not on a commit or a pull request that adds complexity to the hot file', async (t) => {
  const dir = hotRepo(t);
  const head = git(dir, 'rev-parse', 'HEAD');
  const { summary } = await repoQuality(dir, { rev: head, limits: limitsFor('repo'), now: CLOCK });
  assert.deepEqual(summary.hotspots.map((h) => h.file), ['src/hot.js'], 'the repo report lists the hot file');
  writeFiles(dir, { 'src/hot.js': complex('change', ADDED) });
  const to = snapshotTree(dir);
  for (const scope of ['commit', 'pr']) {
    const result = await qualityGate(dir, { from: head, to, limits: limitsFor(scope), mode: 'project', now: CLOCK, repoFiles: listFiles(dir, to), forbid: [] });
    const history = [...result.violations, ...result.warnings].filter((f) => f.rule === 'hotspot' || f.name === 'hotspot');
    assert.deepEqual(history, [], `${scope}: no hotspot finding and no hotspot skip`);
    assert.equal(result.scored.files, 1, `${scope}: the gate scored the hot file`);
  }
});

// ------------------------------------------------------------------------------------------------------- a config from before

// Every limit key the audit's removals took away, as a user or project config written before it may still set them.
const OLD_KEYS = {
  file: { functions: 10 },
  change: { package_files: 1, test_ratio: 1, test_files_added: 1 },
  names: { short_name_span: 5 },
  design: { type_tests: 1, class_groups: 1, surface_unused_percent: 10 },
  history: { co_change_support: 1, co_change_confidence_percent: 10 },
  // A test's parameters, options and conditions are not counted any more, so their limits went with them.
  test: { params: 3, options: 3, conditions: 3 },
};

test('a config that still sets a removed rule\'s limit loads at every scope, and the limit is passed over without a word', () => {
  for (const scope of ['commit', 'pr', 'repo']) {
    for (const where of ['global', 'project']) {
      const r = resolveLimits({ [where]: { quality: { ...OLD_KEYS, [scope]: OLD_KEYS } }, scope });
      assert.deepEqual(r.ignored, [], `${where} at ${scope}: nothing reported`);
      assert.deepEqual(r.limits, limitsFor(scope), `${where} at ${scope}: no limit changed`);
    }
  }
  const wrong = resolveLimits({ project: { quality: { change: { test_ratio: 'many' }, names: 'short' } } });
  assert.deepEqual(wrong.ignored, [], 'a removed limit is passed over whatever its value');
});

test('beside a removed limit, a kept limit is still checked as before', () => {
  const r = resolveLimits({ project: { quality: { change: { test_ratio: 1, untested_lines: 400, exports_added: 2 }, design: { class_groups: 1, wide: 3 }, nameless: {} } } });
  assert.equal(r.limits.change.exports_added, 2, 'a tighter kept limit applies');
  assert.equal(r.limits.change.untested_lines, 300, 'a looser kept limit is ignored');
  assert.deepEqual(r.ignored.map((i) => [i.key, i.reason.startsWith('a project may only tighten') ? 'tighten' : i.reason]).sort(), [
    ['quality.change.untested_lines', 'tighten'], ['quality.design.wide', 'not a quality limit'], ['quality.nameless', 'not a quality limit'],
  ]);
  for (const wrong of ['3', -1, 1.5]) assert.equal(resolveLimits({ global: { quality: { change: { exports_added: wrong } } } }).ignored.length, 1, String(wrong));
});

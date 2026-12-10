// What a line-by-line check of the 5.5.0 quality work against its request found missing: the history window counts every commit,
// merges included; scoped-short-name's span is a limit with a value per level; the docs give each new check the languages the code
// gives it; and the calibration record holds the candidates that widen a check the gate already had.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { qualityGate } from '../scripts/lib/quality/gate.mjs';
import { report } from '../scripts/lib/quality/findings.mjs';
import { DEFAULT_LIMITS, limitsFor, resolveLimits } from '../scripts/lib/quality/limits.mjs';
import { listFiles, snapshotTree } from '../scripts/lib/git-tree.mjs';
import { REPO, makeRepo, writeFiles } from './helpers.mjs';

const CLOCK = '2031-01-01T00:00:00Z';
const ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, env: ENV, encoding: 'utf8' }).trim();
const times = (n, make) => Array.from({ length: n }, (_, i) => make(i));
const all = (result) => [...result.violations, ...result.warnings];
const byRule = (list, rule) => list.filter((f) => f.rule === rule);
const read = (rel) => fs.readFileSync(path.join(REPO, rel), 'utf8');

// ------------------------------------------------------------------------------------------------ the 1,000-commit window

const data = (text) => `data ${Buffer.byteLength(text)}\n${text}\n`;
const jsValue = (i) => `export const v = ${i};\n`;
const nested = (k) => `export function f${k}(a, b, c, d) {\n  if (a) {\n    if (b) {\n      if (c) {\n        if (d) {\n          return 1;\n        }\n      }\n    }\n  }\n  return 0;\n}\n`;
// A file well over the file complexity limit: 30 functions of cognitive complexity 10 each.
const complex = (rev, added = '') => `${times(30, nested).join('')}${added}// rev ${rev}\n`;
const ADDED = 'export function added(a, b) {\n  if (a) {\n    if (b) {\n      return 1;\n    }\n  }\n  return 0;\n}\n';
const filler = (k) => `src/filler${String(k).padStart(3, '0')}.js`;

// A fast-import stream, one commit per entry, a second apart: { files } on main, { side: files } on a side branch made from main,
// or { merge: true }, which merges the side branch into main and changes nothing of main's own.
function stream(entries) {
  let mark = 0;
  let main = null;
  let side = null;
  const out = [];
  entries.forEach((e, i) => {
    mark += 1;
    const ref = e.side ? 'side' : 'main';
    const parents = [main && `from :${main}\n`, e.merge && `merge :${side}\n`].filter(Boolean).join('');
    const files = Object.entries(e.side ?? e.files ?? {}).map(([f, text]) => `M 100644 inline ${f}\n${data(text)}`).join('');
    out.push(`commit refs/heads/${ref}\nmark :${mark}\ncommitter fixture <fixture@example.invalid> ${1767225600 + i} +0000\n${data(`commit ${i}`)}${parents}${files}`);
    if (e.side) side = mark; else main = mark;
  });
  return out.join('');
}

function historyRepo(t, entries) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'somi-trace-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  git(dir, 'init', '-q', '-b', 'main');
  execFileSync('git', ['fast-import', '--quiet'], { cwd: dir, env: ENV, input: stream(entries) });
  git(dir, 'reset', '-q', '--hard', 'main');
  return dir;
}

test('the history checks count merge commits toward the last 1,000, so a merge-heavy history does not read further back', async (t) => {
  // hot.js changed 40 times, then 1,000 commits: 860 on main and 70 side commits each merged back. Counted with its merges, every
  // revision of hot.js is past the window; counted without them, all 40 are inside it.
  const start = { files: { 'README.md': 'fixture\n', 'src/hot.js': complex(0), ...Object.fromEntries(times(100, (k) => [filler(k), jsValue(0)])) } };
  const hot = times(40, (i) => ({ files: { 'src/hot.js': complex(i + 1) } }));
  const main = times(860, (i) => ({ files: { [filler(i % 100)]: jsValue(i + 1) } }));
  const merged = times(70, (i) => [{ side: { [`src/side${i}.js`]: jsValue(i) } }, { merge: true }]).flat();
  const dir = historyRepo(t, [start, ...hot, ...main, ...merged]);
  assert.equal(Number(git(dir, 'rev-list', '--count', 'HEAD')) - 41, 1000, 'the fixture has 1,000 commits after the last revision of hot.js');
  const head = git(dir, 'rev-parse', 'HEAD');
  writeFiles(dir, { 'src/hot.js': complex('change', ADDED) });
  const to = snapshotTree(dir);
  const result = await qualityGate(dir, { from: head, to, limits: limitsFor('pr'), mode: 'project', scope: 'pr', now: CLOCK, repoFiles: listFiles(dir, to), forbid: [] });
  assert.deepEqual(byRule(all(result), 'hotspot'), []);
});

// ----------------------------------------------------------------------------------------- scoped-short-name's span as a limit

test('scoped-short-name\'s span is a limit with one value per level: strict 15, standard a third looser, relaxed no tighter', () => {
  assert.equal(DEFAULT_LIMITS.names.short_name_span, 15);
  assert.equal(limitsFor('pr', 'strict').names.short_name_span, 15);
  assert.equal(limitsFor('pr', 'standard').names.short_name_span, 20);
  assert.ok(limitsFor('pr', 'relaxed').names.short_name_span >= 20);
  for (const scope of ['commit', 'pr', 'repo']) assert.equal(limitsFor(scope).names.short_name_span, 15, scope);
});

test('a project may only tighten scoped-short-name\'s span: a looser value is ignored and reported, a wrong type is reported', () => {
  const tighter = resolveLimits({ project: { quality: { names: { short_name_span: 10 } } } });
  assert.equal(tighter.limits.names.short_name_span, 10);
  assert.deepEqual(tighter.ignored, []);
  const looser = resolveLimits({ project: { quality: { names: { short_name_span: 16 } } } });
  assert.equal(looser.limits.names.short_name_span, 15);
  assert.deepEqual(looser.ignored.map((i) => i.key), ['quality.names.short_name_span']);
  assert.match(looser.ignored[0].reason, /only tighten/);
  for (const wrong of ['15', 15.5, -1, null, true]) {
    const r = resolveLimits({ project: { quality: { names: { short_name_span: wrong } } } });
    assert.equal(r.limits.names.short_name_span, 15, String(wrong));
    assert.deepEqual(r.ignored.map((i) => i.key), ['quality.names.short_name_span'], String(wrong));
  }
  assert.deepEqual(resolveLimits({ project: { quality: {} } }).limits.names, { short_name_span: 15 });
  assert.equal(resolveLimits({ global: { quality: { names: { short_name_span: 30 } } } }).limits.names.short_name_span, 30, 'the user\'s own file may loosen it');
});

// A function whose parameter `qq` is used on its last line, `span` lines after the line that declares it.
const spanning = (span) => `export function run(qq) {\n${times(span - 2, (i) => `  console.info(${i});\n`).join('')}  return qq;\n}\n`;

async function shortNames(t, file, limits = limitsFor('pr')) {
  const dir = makeRepo(t, { 'README.md': 'fixture\n' });
  const from = git(dir, 'rev-parse', 'HEAD');
  writeFiles(dir, { 'src/a.js': file });
  const to = snapshotTree(dir);
  const result = await qualityGate(dir, { from, to, limits, mode: 'project', scope: 'pr', now: CLOCK, repoFiles: listFiles(dir, to) });
  return byRule(all(result), 'scoped-short-name');
}

test('scoped-short-name fires past the span limit and not at it, at the limit the gate is given, and says the span', async (t) => {
  assert.deepEqual(await shortNames(t, spanning(15)), []);
  const past = await shortNames(t, spanning(16));
  assert.deepEqual(past.map((f) => [f.name, f.value, f.limit]), [['qq', 16, 15]]);
  const limits = limitsFor('pr');
  limits.names.short_name_span = 10;
  assert.deepEqual((await shortNames(t, spanning(11), limits)).map((f) => [f.value, f.limit]), [[11, 10]]);
  assert.deepEqual(await shortNames(t, spanning(16), limitsFor('pr', 'standard')), []);
});

// ------------------------------------------------------------------------------------------------- the docs give the languages

// The checks the code runs in fewer languages than JavaScript, TypeScript, Python and C#, with the languages it runs them in.
const NARROW = {
  'explicit-any': ['TypeScript'],
  'non-null-assertion': ['TypeScript'],
  'interface-widened': ['TypeScript', 'Python', 'C#'],
  'speculative-interface': ['TypeScript', 'Python'],
  'override-arity': ['JavaScript', 'Python'],
  'concrete-override': ['TypeScript', 'Python', 'C#'],
  'unused-interface-surface': ['TypeScript', 'C#'],
};
const LANGUAGES = ['JavaScript', 'TypeScript', 'Python', 'C#'];

for (const doc of ['docs/configuration.md', 'docs/ARCHITECTURE.md']) {
  test(`${doc} gives each narrower new check the languages the gate runs it in, and no other`, () => {
    for (const [rule, languages] of Object.entries(NARROW)) {
      const row = read(doc).split('\n').find((l) => l.startsWith(`| \`${rule}\` |`));
      assert.ok(row, `${rule} has a row in ${doc}`);
      const named = LANGUAGES.filter((l) => new RegExp(`(?<![A-Za-z])${l.replace('#', '\\#')}(?![A-Za-z])`).test(row.split('|')[doc.endsWith('configuration.md') ? 2 : 3]));
      assert.deepEqual(named, languages, `${rule} in ${doc}`);
    }
  });
}

// ------------------------------------------------------------------------- the record holds the candidates that widen a check

test('the calibration record holds a measured row for each candidate that widens a check the gate already had', () => {
  const record = read('benchmarks/quality/records/calibration-2026-12.md');
  for (const id of ['G-12', 'G-13', 'G-21', 'G-22', 'G-23', 'G-24', 'G-25']) {
    assert.ok(new RegExp(`^\\| ${id} \\| .*\\d+(\\.\\d)?% \\|`, 'm').test(record), `${id} has a row with its rates`);
  }
});

// Where a finding of `rule` in a file of `language` goes.
function placeOf(rule, language) {
  const ctx = { mode: 'project', violations: [], warnings: [] };
  report(ctx, { rule, file: 'x', line: 1, value: 1, limit: 0 }, language);
  return ctx.violations.length === 1 ? 'fails' : 'advises';
}

test('a widened check fails in its new language where that language\'s rates are at most 5%, and advises where one is over', () => {
  assert.equal(placeOf('interface-members', 'c-sharp'), 'advises', 'C# 7.0% of interfaces');
  assert.equal(placeOf('interface-members', 'typescript'), 'fails', 'TypeScript keeps its calibrated limit');
  assert.equal(placeOf('type-switch', 'c-sharp'), 'fails', 'C# 0.8% at HEAD, 0.0% of commits');
  assert.equal(placeOf('class-methods', 'c-sharp'), 'advises', 'C# 5.6% of commits');
  assert.equal(placeOf('class-lines', 'c-sharp'), 'advises', 'C# 28.9% of commits');
  assert.equal(placeOf('cycle', 'python'), 'advises', 'Python 32.7% at HEAD');
  assert.equal(placeOf('suppression', 'c-sharp'), 'fails', 'a suppression fails in every language');
});

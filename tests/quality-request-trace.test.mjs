// What a line-by-line check of the 5.5.0 quality work against its request found missing: the history window counts every commit,
// merges included; the docs give each new check the languages the code gives it; and the calibration record holds the candidates that
// widen a check the gate already had. scoped-short-name's span was a limit here too, until the rule audit of 2026-12-17 removed it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { report } from '../scripts/lib/quality/findings.mjs';
import { limitsFor } from '../scripts/lib/quality/limits.mjs';
import { repoQuality } from '../scripts/lib/quality/repo.mjs';
import { REPO } from './helpers.mjs';

const CLOCK = '2031-01-01T00:00:00Z';
const ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, env: ENV, encoding: 'utf8' }).trim();
const times = (n, make) => Array.from({ length: n }, (_, i) => make(i));
const read = (rel) => fs.readFileSync(path.join(REPO, rel), 'utf8');

// ------------------------------------------------------------------------------------------------ the 1,000-commit window

const data = (text) => `data ${Buffer.byteLength(text)}\n${text}\n`;
const jsValue = (i) => `export const v = ${i};\n`;
const nested = (k) => `export function f${k}(a, b, c, d) {\n  if (a) {\n    if (b) {\n      if (c) {\n        if (d) {\n          return 1;\n        }\n      }\n    }\n  }\n  return 0;\n}\n`;
// A file well over the file complexity limit: 30 functions of cognitive complexity 10 each.
const complex = (rev) => `${times(30, nested).join('')}// rev ${rev}\n`;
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

test('the history check counts merge commits toward the last 1,000, so a merge-heavy history does not read further back', async (t) => {
  // hot.js changed 40 times, then 1,000 commits: 860 on main and 70 side commits each merged back. Counted with its merges, every
  // revision of hot.js is past the window; counted without them, all 40 are inside it.
  const start = { files: { 'README.md': 'fixture\n', 'src/hot.js': complex(0), ...Object.fromEntries(times(100, (k) => [filler(k), jsValue(0)])) } };
  const hot = times(40, (i) => ({ files: { 'src/hot.js': complex(i + 1) } }));
  const main = times(860, (i) => ({ files: { [filler(i % 100)]: jsValue(i + 1) } }));
  const merged = times(70, (i) => [{ side: { [`src/side${i}.js`]: jsValue(i) } }, { merge: true }]).flat();
  const dir = historyRepo(t, [start, ...hot, ...main, ...merged]);
  assert.equal(Number(git(dir, 'rev-list', '--count', 'HEAD')) - 41, 1000, 'the fixture has 1,000 commits after the last revision of hot.js');
  const { summary } = await repoQuality(dir, { rev: git(dir, 'rev-parse', 'HEAD'), limits: limitsFor('repo'), now: CLOCK });
  assert.deepEqual(summary.hotspots, []);
});

// ------------------------------------------------------------------------------------------------- the docs give the languages

// The checks the code runs in fewer languages than JavaScript, TypeScript, Python and C#, with the languages it runs them in.
const NARROW = {
  'explicit-any': ['TypeScript'],
  'non-null-assertion': ['TypeScript'],
  'override-arity': ['JavaScript', 'Python'],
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
  assert.equal(placeOf('class-methods', 'c-sharp'), 'advises', 'C# 5.6% of commits');
  assert.equal(placeOf('class-lines', 'c-sharp'), 'advises', 'C# 28.9% of commits');
  assert.equal(placeOf('cycle', 'python'), 'advises', 'Python 32.7% at HEAD');
  assert.equal(placeOf('suppression', 'c-sharp'), 'fails', 'a suppression fails in every language');
});

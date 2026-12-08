// The history checks' parameters are limits under quality.history, each written so that a lower value reports more: how hot a file
// must be for hotspot (hot_percentile), and how often two files must change together for co-change (co_change_support and
// co_change_confidence_percent). Each is read from the limits the gate is given, so a level or a tighter project value applies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreCoChanges } from '../scripts/lib/quality/co-change.mjs';
import { hotspotsOf } from '../scripts/lib/quality/history.mjs';
import { limitsFor, resolveLimits } from '../scripts/lib/quality/limits.mjs';

// A history of `commits`, each a list of files, with each file's revisions counted from them.
function historyOf(commits) {
  const revisions = new Map();
  for (const c of commits) for (const f of c) revisions.set(f, (revisions.get(f) ?? 0) + 1);
  return { revisions, commits: commits.map((c) => new Set(c)) };
}

const times = (n, make) => Array.from({ length: n }, (_, i) => make(i));

// Ten files, f0 changed 10 times down to f9 changed once, all of them over the complexity limit.
const RANKED = historyOf(times(10, (i) => times(10 - i, () => `f${i}.js`)).flat().map((f) => [f]));
const TOTALS = times(10, (i) => ({ file: `f${i}.js`, cognitive: 200 }));
const hot = (percentile) => hotspotsOf(RANKED, TOTALS, 100, percentile).map((h) => h.file);

test('hot_percentile: a file is hot when its revisions reach the files above it, and a lower value reports more', () => {
  assert.deepEqual(hot(90), ['f0.js'], 'the hottest tenth at strict');
  assert.deepEqual(hot(70), ['f0.js', 'f1.js', 'f2.js'], 'the hottest three tenths');
  assert.deepEqual(hot(99), ['f0.js'], 'the hottest file is still hot at relaxed');
  assert.deepEqual(hot(100), [], 'at 100 no file is above it');
  assert.deepEqual(hot(0), times(9, (i) => `f${i}.js`), 'at 0 every file changed more than once');
});

test('hot_percentile left out is the strict value', () => {
  assert.deepEqual(hotspotsOf(RANKED, TOTALS, 100).map((h) => h.file), hot(limitsFor('pr').history.hot_percentile));
});

// a.js changed in `together` commits with b.js and in `alone` commits without it.
function coChanged(together, alone, history) {
  const commits = [...times(together, () => ['a.js', 'b.js']), ...times(alone, () => ['a.js'])];
  const ctx = { mode: 'project', limits: { history }, repoFiles: ['a.js', 'b.js'], violations: [], warnings: [] };
  scoreCoChanges(ctx, historyOf(commits), new Map([['a.js', { status: 'M' }]]));
  return [...ctx.violations, ...ctx.warnings].filter((f) => f.rule === 'co-change').map((f) => f.other);
}

const STRICT = limitsFor('pr').history;

test('co_change_support: two files must share at least that many commits, and a lower value reports more', () => {
  assert.deepEqual(coChanged(3, 0, STRICT), ['b.js'], 'at the support of 3');
  assert.deepEqual(coChanged(2, 0, STRICT), [], 'one commit short of it');
  assert.deepEqual(coChanged(2, 0, { ...STRICT, co_change_support: 2 }), ['b.js'], 'a tighter support of 2');
  assert.deepEqual(coChanged(4, 0, limitsFor('pr', 'standard').history), ['b.js'], 'at standard, 4');
  assert.deepEqual(coChanged(3, 0, limitsFor('pr', 'standard').history), [], 'past standard');
});

test('co_change_confidence_percent: the partner must be in at least that share of the file commits, and a lower value reports more', () => {
  assert.deepEqual(coChanged(9, 1, STRICT), ['b.js'], '9 of 10 is 90%');
  assert.deepEqual(coChanged(8, 1, STRICT), [], '8 of 9 is under 90%');
  assert.deepEqual(coChanged(8, 1, { ...STRICT, co_change_confidence_percent: 88 }), ['b.js'], 'a tighter 88%');
  assert.deepEqual(coChanged(9, 1, limitsFor('pr', 'relaxed').history), [], 'relaxed asks for 99%');
});

test('a project may lower the history limits, which reports more, and may not raise them', () => {
  const tighter = resolveLimits({ project: { quality: { history: { hot_percentile: 80, co_change_support: 2, co_change_confidence_percent: 75 } } } });
  assert.deepEqual(tighter.limits.history, { hot_percentile: 80, co_change_support: 2, co_change_confidence_percent: 75 });
  assert.deepEqual(tighter.ignored, []);
  const looser = resolveLimits({ project: { quality: { history: { hot_percentile: 95 } } } });
  assert.equal(looser.limits.history.hot_percentile, 90);
  assert.ok(looser.ignored.some((i) => i.where === 'project' && i.key === 'quality.history.hot_percentile'));
});

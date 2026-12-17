// hotspot's parameter is a limit under quality.history, written so that a lower value reports more: how hot a file must be
// (hot_percentile). It is read from the limits the repo report is given, so a level or a tighter project value applies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hotspotsOf } from '../scripts/lib/quality/history.mjs';
import { limitsFor, resolveLimits } from '../scripts/lib/quality/limits.mjs';

// A history of `commits`, each a list of files, with each file's revisions counted from them.
function historyOf(commits) {
  const revisions = new Map();
  for (const c of commits) for (const f of c) revisions.set(f, (revisions.get(f) ?? 0) + 1);
  return { revisions };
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

test('a project may lower the history limit, which reports more, and may not raise them', () => {
  const tighter = resolveLimits({ project: { quality: { history: { hot_percentile: 80 } } } });
  assert.deepEqual(tighter.limits.history, { hot_percentile: 80 });
  assert.deepEqual(tighter.ignored, []);
  const looser = resolveLimits({ project: { quality: { history: { hot_percentile: 95 } } } });
  assert.equal(looser.limits.history.hot_percentile, 90);
  assert.ok(looser.ignored.some((i) => i.where === 'project' && i.key === 'quality.history.hot_percentile'));
});

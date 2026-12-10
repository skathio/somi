// Edges of the history and coverage checks the rule tests leave open: a history that is missing rather than shallow, a coverage report
// older than the change, a report that names files by absolute path, a report that is a link rather than a file, and how the findings
// read in the one-line summary.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { qualityGate } from '../scripts/lib/quality/gate.mjs';
import { limitsFor } from '../scripts/lib/quality/limits.mjs';
import { describeAll } from '../scripts/lib/quality/run.mjs';
import { listFiles, snapshotTree } from '../scripts/lib/git-tree.mjs';
import { makeRepo, writeFiles } from './helpers.mjs';

const CLOCK = '2031-01-01T00:00:00Z';
const EMPTY_TREE = execFileSync('git', ['hash-object', '-t', 'tree', '--stdin'], { input: '', encoding: 'utf8' }).trim();
const head = (dir) => execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();

async function gateFrom(dir, from, change) {
  writeFiles(dir, change);
  const tree = snapshotTree(dir);
  return qualityGate(dir, { from, to: tree, limits: limitsFor('pr'), mode: 'project', now: CLOCK, repoFiles: listFiles(dir, tree), forbid: [] });
}

const all = (r) => [...r.violations, ...r.warnings];
const byRule = (r, rule) => all(r).filter((f) => f.rule === rule);
const START = 'export function base(a) {\n  return a + 1;\n}\n';
const GROWN = `${START}export function more(a) {\n  if (a) {\n    return 1;\n  }\n  return 0;\n}\n`;
const lcov = (file, hits) => `TN:\nSF:${file}\n${Object.entries(hits).map(([l, n]) => `DA:${l},${n}`).join('\n')}\nend_of_record\n`;

test('with no commit before the change, hotspot and co-change say they were skipped and fail nothing', async (t) => {
  const dir = makeRepo(t, { 'src/one.js': START, '.gitignore': '.somi\n' });
  const result = await gateFrom(dir, EMPTY_TREE, { 'src/one.js': GROWN });
  const skips = result.warnings.filter((w) => w.rule === 'check-skipped').map((w) => w.name).sort();
  assert.deepEqual(skips, ['co-change', 'hotspot']);
  assert.equal(result.ok, true);
});

test('a benchmark reads no history, so it neither runs the history checks nor reports them skipped', async (t) => {
  const dir = makeRepo(t, { 'src/one.js': START, '.gitignore': '.somi\n' });
  writeFiles(dir, { 'src/one.js': GROWN });
  const tree = snapshotTree(dir);
  const result = await qualityGate(dir, { from: EMPTY_TREE, to: tree, limits: limitsFor('pr'), mode: 'benchmark', now: CLOCK, repoFiles: listFiles(dir, tree) });
  assert.deepEqual(result.warnings.filter((w) => w.rule === 'check-skipped'), []);
});

test('a coverage report older than a file it covers is skipped with a warning, since its lines no longer match', async (t) => {
  const dir = makeRepo(t, { 'src/one.js': START, '.gitignore': '.somi\n' });
  writeFiles(dir, { 'coverage/lcov.info': lcov('src/one.js', { 1: 1, 6: 0 }) });
  const old = new Date('2020-01-01T00:00:00Z');
  fs.utimesSync(path.join(dir, 'coverage/lcov.info'), old, old);
  const result = await gateFrom(dir, head(dir), { 'src/one.js': GROWN });
  assert.deepEqual(byRule(result, 'uncovered-added-lines'), []);
  assert.ok(result.warnings.some((w) => w.rule === 'check-skipped' && w.name === 'uncovered-added-lines' && w.file === 'coverage/lcov.info'));
});

test('an lcov report that names files by absolute path is read against the project root', async (t) => {
  const dir = makeRepo(t, { 'src/one.js': START, '.gitignore': '.somi\n' });
  const result = await gateFrom(dir, head(dir), { 'src/one.js': GROWN, 'lcov.info': lcov(path.join(fs.realpathSync(dir), 'src', 'one.js'), { 5: 1, 6: 0 }) });
  assert.deepEqual(byRule(result, 'uncovered-added-lines').map((f) => `${f.file}:${f.line}`), ['src/one.js:6']);
});

test('a coverage report that is a link and not a file is not read', async (t) => {
  const dir = makeRepo(t, { 'src/one.js': START, '.gitignore': '.somi\n' });
  writeFiles(dir, { 'elsewhere.txt': lcov('src/one.js', { 6: 0 }) });
  fs.symlinkSync(path.join(dir, 'elsewhere.txt'), path.join(dir, 'lcov.info'));
  const result = await gateFrom(dir, head(dir), { 'src/one.js': GROWN });
  assert.deepEqual(byRule(result, 'uncovered-added-lines'), []);
});

test('the one-line summary of a history or coverage finding says what it found', () => {
  const lines = describeAll([
    { rule: 'co-change', file: 'src/a.js', line: 1, name: 'src/b.js', value: 8, limit: 8, message: 'src/b.js changed with it in 8 of its 8 commits, and this change leaves it alone' },
    { rule: 'check-skipped', file: '.', line: 1, name: 'hotspot', message: 'hotspot was skipped: the clone is shallow, so how often a file changes is not known' },
  ], 'pr');
  assert.deepEqual(lines, [
    'co-change src/a.js:1 src/b.js: src/b.js changed with it in 8 of its 8 commits, and this change leaves it alone',
    'check-skipped .:1 hotspot: hotspot was skipped: the clone is shallow, so how often a file changes is not known',
  ]);
});

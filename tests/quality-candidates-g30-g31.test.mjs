// The parts of the 2026-12 research's candidates G-17 to G-34 that are not one named rule on a change: the risk profile of the repo
// report (G-30), rules written as tree-sitter queries (G-31), and the extensions to Python and C# that stay advice until those languages
// are calibrated for them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { qualityGate } from '../scripts/lib/quality/gate.mjs';
import { limitsFor } from '../scripts/lib/quality/limits.mjs';
import { compiledQuery } from '../scripts/lib/quality/parse.mjs';
import { QUERIES } from '../scripts/lib/quality/queries.mjs';
import { repoQuality } from '../scripts/lib/quality/repo.mjs';
import { riskProfile } from '../scripts/lib/quality/risk-profile.mjs';
import { listFiles, snapshotTree } from '../scripts/lib/git-tree.mjs';
import { makeRepo, writeFiles } from './helpers.mjs';

const head = (dir) => execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();

async function gateOn(t, after, before = { 'README.md': 'fixture\n' }) {
  const dir = makeRepo(t, before);
  const from = head(dir);
  writeFiles(dir, after);
  const to = snapshotTree(dir);
  return qualityGate(dir, { from, to, limits: limitsFor('pr'), now: '2031-01-01T00:00:00Z', repoFiles: listFiles(dir, to) });
}

test('the risk profile weighs each product function by its lines, in bands by the complexity limit, and names the largest', () => {
  const fn = (name, cognitive, lines, kind = 'function') => ({ file: 'src/a.js', line: 1, name, kind, cognitive, lines });
  const profile = riskProfile([fn('a', 15, 60), fn('b', 16, 20), fn('c', 30, 10), fn('d', 31, 10), fn('t', 99, 500, 'test')], { limit: 15, far: 30, codeLines: 200, copiedLines: 20 });
  assert.deepEqual(profile, { lines: 100, within: 0.6, over: 0.3, far_over: 0.1, copied: 0.1, largest: { file: 'src/a.js', line: 1, name: 'a', lines: 60 } });
  assert.deepEqual(riskProfile([], { limit: 15, far: 30, codeLines: 0, copiedLines: 0 }), { lines: 0, within: 0, over: 0, far_over: 0, copied: 0, largest: null });
  assert.equal(riskProfile([fn('a', 1, 1)], { limit: 15, far: 30, codeLines: 10, copiedLines: 40 }).copied, 1, 'a share is never more than the whole');
});

test('the repo report carries the risk profile of the codebase as it stands', async (t) => {
  const pyramid = 'export function legacy(xs, a, b) {\n  for (const x of xs) {\n    for (const y of x) {\n      if (a) { if (b) { if (y) { if (x) { return y; } } } }\n    }\n  }\n  return null;\n}\n';
  const dir = makeRepo(t, { 'src/old.js': pyramid, 'src/ok.js': 'export function ok(a) {\n  return a + 1;\n}\n' });
  const { summary } = await repoQuality(dir, { rev: head(dir), limits: limitsFor('repo'), now: '2031-01-01T00:00:00Z' });
  assert.equal(summary.risk_profile.within + summary.risk_profile.over + summary.risk_profile.far_over, 1);
  assert.ok(summary.risk_profile.over > 0, 'the old pyramid is over the limit');
  assert.equal(summary.risk_profile.largest.name, 'legacy');
});

test('every rule written as a query compiles against its vendored grammar, and a pattern the grammar cannot match throws', async () => {
  assert.ok(QUERIES.length > 0);
  for (const row of QUERIES) {
    for (const pattern of [row.pattern, row.unless].filter(Boolean)) assert.ok(await compiledQuery(row.language, pattern), `${row.rule} in ${row.language}`);
    assert.ok(['product', 'test', 'any'].includes(row.where), row.rule);
  }
  await assert.rejects(compiledQuery('c-sharp', '(no_such_node) @hit'));
});

test('a query rule reports only on the lines the change added, and only in the code it holds', async (t) => {
  const write = (body) => `namespace App {\n  public class Job {\n    public void Run() {\n${body}\n    }\n  }\n}\n`;
  const before = { 'src/Job.cs': write('      Console.WriteLine("old");') };
  const result = await gateOn(t, { 'src/Job.cs': write('      Console.WriteLine("old");\n      Console.WriteLine("new");'), 'tests/JobTests.cs': write('      Assert.IsTrue(true);\n      Console.WriteLine("in a test");') }, before);
  const found = [...result.violations, ...result.warnings].filter((f) => f.rule === 'console' || f.rule === 'trivial-assertion').map((f) => `${f.rule}:${f.file}:${f.line}`);
  assert.deepEqual(found.sort(), ['console:src/Job.cs:5', 'trivial-assertion:tests/JobTests.cs:4']);
});

test('a design limit in C# and a new loop in Python are advice until their own calibration, where JavaScript fails on them', async (t) => {
  const methods = (n, indent) => Array.from({ length: n }, (_, i) => `${indent}M${i}() { return ${i}; }`).join('\n');
  const result = await gateOn(t, {
    'src/Box.cs': `namespace App {\n  public class Box {\n${methods(21, '    public int ')}\n  }\n}\n`,
    'src/box.js': `export class Box {\n${methods(21, '  ')}\n}\n`,
  });
  assert.deepEqual(result.violations.filter((v) => v.rule === 'class-methods').map((v) => v.file), ['src/box.js']);
  assert.deepEqual(result.warnings.filter((v) => v.rule === 'class-methods').map((v) => v.file), ['src/Box.cs']);
  const loop = await gateOn(t, { 'pkg/b.py': 'from pkg.a import a\n\n\ndef b():\n    return a()\n' }, { 'pkg/a.py': 'from pkg.b import b\n\n\ndef a():\n    return 1\n', 'pkg/b.py': 'def b():\n    return 1\n' });
  assert.deepEqual(loop.violations.filter((v) => v.rule === 'cycle'), []);
  assert.deepEqual(loop.warnings.filter((v) => v.rule === 'cycle').map((v) => v.file), ['pkg/b.py']);
});

test('no-test-change waits for a change larger than a commit may add to one file', async (t) => {
  const fns = (n) => Array.from({ length: n }, (_, i) => `export function f${i}(a) {\n  return a + ${i + 3};\n}\n`).join('');
  const quiet = await gateOn(t, { 'src/a.js': fns(100) });
  assert.deepEqual([...quiet.violations, ...quiet.warnings].filter((w) => w.rule === 'no-test-change'), [], '300 lines is at the size');
  const loud = await gateOn(t, { 'src/a.js': `${fns(100)}export const more = 1;\n` });
  assert.deepEqual(loud.violations.filter((w) => w.rule === 'no-test-change').map((w) => [w.value, w.limit]), [[301, 300]], 'it fails the change');
});

test('no-test-change does not count a test the change deletes as a test it touched', async (t) => {
  const fns = (n) => Array.from({ length: n }, (_, i) => `export function f${i}(a) {\n  return a + ${i + 3};\n}\n`).join('');
  const before = { 'README.md': 'fixture\n', 'tests/a.test.mjs': "import 'node:test';\n", 'tests/b.test.mjs': "import 'node:test';\n" };
  const dir = makeRepo(t, before);
  const from = head(dir);
  writeFiles(dir, { 'src/a.js': `${fns(100)}export const more = 1;\n` });
  fs.rmSync(path.join(dir, 'tests/a.test.mjs'));
  const deleted = await qualityGate(dir, { from, to: snapshotTree(dir), limits: limitsFor('pr'), now: '2031-01-01T00:00:00Z', repoFiles: listFiles(dir, snapshotTree(dir)) });
  assert.deepEqual(deleted.violations.filter((w) => w.rule === 'no-test-change').map((w) => w.value), [301], 'deleting a test fails as touching none');
  writeFiles(dir, { 'tests/b.test.mjs': "import 'node:test';\n// more\n" });
  const edited = await qualityGate(dir, { from, to: snapshotTree(dir), limits: limitsFor('pr'), now: '2031-01-01T00:00:00Z', repoFiles: listFiles(dir, snapshotTree(dir)) });
  assert.deepEqual(edited.violations.filter((w) => w.rule === 'no-test-change'), [], 'editing another test passes');
});

const testLines = (n) => Array.from({ length: n }, (_, i) => `assert.equal(f${i % 7}(1), ${i});`).join('\n') + '\n';
const productLines = (n) => Array.from({ length: n }, (_, i) => `export const c${i} = ${i};`).join('\n') + '\n';
const weight = (found) => [...found.violations, ...found.warnings].filter((w) => w.rule === 'test-heavy-change').map((w) => [w.value, w.product, w.limit]);

test('test-heavy-change fires when added test lines pass the ratio times the added product lines, and not at it', async (t) => {
  assert.deepEqual(weight(await gateOn(t, { 'src/a.js': productLines(20), 'tests/a.test.mjs': testLines(60) })), [], '60 is 3 times 20');
  assert.deepEqual(weight(await gateOn(t, { 'src/a.js': productLines(20), 'tests/a.test.mjs': testLines(61) })), [[61, 20, 60]]);
});

test('test-heavy-change waits for 20 added product lines, so a small fix with a thorough test passes', async (t) => {
  assert.deepEqual(weight(await gateOn(t, { 'src/a.js': productLines(19), 'tests/a.test.mjs': testLines(200) })), []);
});

test('test-heavy-change is looser at the standard level', async (t) => {
  const dir = makeRepo(t, { 'README.md': 'fixture\n' });
  const from = head(dir);
  writeFiles(dir, { 'src/a.js': productLines(20), 'tests/a.test.mjs': testLines(81) });
  const to = snapshotTree(dir);
  const found = await qualityGate(dir, { from, to, limits: limitsFor('pr', 'standard'), now: '2031-01-01T00:00:00Z', repoFiles: listFiles(dir, to) });
  assert.deepEqual(weight(found), [[81, 20, 80]]);
});

test('test-files-added fires on a third new test file and not on a second', async (t) => {
  const files = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`tests/t${i}.test.mjs`, testLines(2)]));
  const made = async (n) => {
    const found = await gateOn(t, files(n));
    return [...found.violations, ...found.warnings].filter((w) => w.rule === 'test-files-added').map((w) => [w.value, w.limit]);
  };
  assert.deepEqual(await made(2), []);
  assert.deepEqual(await made(3), [[3, 2]]);
});

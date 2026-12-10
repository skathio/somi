// shared-code-changed counts only product modules as the owners of an export. A benchmark imports the code to measure it, as a test
// does, and a module in a folder the gate does not score (docs, examples, fixtures, playgrounds) is not product, so neither is a
// second owner.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { qualityGate } from '../scripts/lib/quality/gate.mjs';
import { limitsFor } from '../scripts/lib/quality/limits.mjs';
import { listFiles, snapshotTree } from '../scripts/lib/git-tree.mjs';
import { makeRepo, writeFiles } from './helpers.mjs';

const NOW = '2031-01-01T00:00:00Z';
const fmt = (body) => `export function format(x) {\n  return ${body};\n}\n`;
const user = (depth) => `import { format } from '${'../'.repeat(depth)}shared/format.js';\n\nexport const show = (x) => format(x);\n`;

// The files that give shared-code-changed when a change edits shared/format.js, which each path in `importers` imports.
async function sharedOn(t, importers) {
  const before = { 'shared/format.js': fmt('String(x)') };
  for (const file of importers) before[file] = user(file.split('/').length - 1);
  const dir = makeRepo(t, before);
  const from = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
  writeFiles(dir, { 'shared/format.js': fmt('String(x).trim()') });
  const to = snapshotTree(dir);
  const result = await qualityGate(dir, { from, to, limits: limitsFor('pr'), mode: 'project', scope: 'pr', now: NOW, repoFiles: listFiles(dir, to) });
  return [...result.violations, ...result.warnings].filter((f) => f.rule === 'shared-code-changed');
}

test('shared-code-changed does not count a benchmark as a second owner', async (t) => {
  assert.deepEqual(await sharedOn(t, ['src/main.js', 'benchmarks/run.js']), []);
  assert.deepEqual(await sharedOn(t, ['src/main.js', 'bench/run.js']), []);
});

test('shared-code-changed does not count docs, examples, fixtures or playgrounds as owners', async (t) => {
  assert.deepEqual(await sharedOn(t, ['src/main.js', 'examples/demo.js', 'docs/snippet.js', 'fixtures/case.js', 'playground/try.js']), []);
});

test('shared-code-changed still fires on two product areas, with a benchmark beside them', async (t) => {
  const list = await sharedOn(t, ['web/page.js', 'cli/main.js', 'benchmarks/run.js']);
  assert.deepEqual(list.map((f) => [f.file, f.name, f.value, f.limit]), [['shared/format.js', 'format', 2, 1]]);
});

test('shared-code-changed still fires when the product areas sit under a benchmark-like name deeper down', async (t) => {
  const list = await sharedOn(t, ['web/page.js', 'cli/benchmarking/main.js']);
  assert.deepEqual(list.map((f) => f.value), [2]);
});

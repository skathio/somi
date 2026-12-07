// The 5.5.0 fixes to checks the gate already has: log-only-catch on a C# catch that only logs, a C# params array counted as one
// parameter, and an added @SuppressWarnings or # pylint: skip-file counted as a suppression.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { qualityGate } from '../scripts/lib/quality/gate.mjs';
import { DEFAULT_LIMITS } from '../scripts/lib/quality/limits.mjs';
import { unitsOf } from '../scripts/lib/quality/metrics.mjs';
import { parseSource } from '../scripts/lib/quality/parse.mjs';
import { scoreSlop } from '../scripts/lib/quality/slop.mjs';
import { listFiles, snapshotTree } from '../scripts/lib/git-tree.mjs';
import { makeRepo, writeFiles } from './helpers.mjs';

const EVERY_LINE = [[1, 1e9]];
const cs = (body) => `namespace App {\n  public class C {\n${body}\n  }\n}\n`;
const catching = (handler) => cs(`    public void Run() {\n      try { Work(); }\n      catch (Exception e) {\n${handler}\n      }\n    }`);

async function catchRules(code) {
  const parsed = await parseSource('src/C.cs', code);
  const ctx = { mode: 'project', violations: [], warnings: [] };
  try { scoreSlop(ctx, { file: 'src/C.cs', tree: parsed.tree, added: EVERY_LINE, language: parsed.language, test: false }); } finally { parsed.tree.delete(); }
  return [...ctx.violations, ...ctx.warnings].map((f) => f.rule);
}

async function paramsOf(method) {
  const parsed = await parseSource('src/C.cs', cs(method));
  try { return unitsOf(parsed.tree, { file: 'src/C.cs' }).map((u) => [u.name, u.params]); } finally { parsed.tree.delete(); }
}

// A repository with a first commit, and the gate run over what was written after it.
function repo(t, files) {
  const dir = makeRepo(t, files);
  const from = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
  const gate = () => { const to = snapshotTree(dir); return qualityGate(dir, { from, to, limits: DEFAULT_LIMITS, mode: 'project', now: '2031-01-01T00:00:00Z', repoFiles: listFiles(dir, to) }); };
  return { write: (more) => writeFiles(dir, more), gate };
}
const all = (result) => [...result.violations, ...result.warnings];
const suppressionLines = (result) => result.violations.filter((v) => v.rule === 'suppression').map((v) => [v.file, v.line]);

test('a C# catch whose only statement logs through _logger.LogError, Log.Error or Console.WriteLine is a log-only-catch', async () => {
  for (const call of ['_logger.LogError(e, "x");', 'Log.Error(e, "x");', 'Console.WriteLine(e);']) {
    assert.deepEqual(await catchRules(catching(`        ${call}`)), ['log-only-catch'], call);
  }
});

test('the logger name in a C# catch is matched without regard to case', async () => {
  for (const call of ['_Logger.LogError(e, "x");', '_LOGGER.LogError(e, "x");', 'Logger.LogWarning(e, "x");', 'logger.LogWarning(e, "x");', 'log.Error(e, "x");', 'LOG.Error(e, "x");']) {
    assert.deepEqual(await catchRules(catching(`        ${call}`)), ['log-only-catch'], call);
  }
});

test('a C# catch that logs and then handles the error, or only calls something other than a logger, is not a log-only-catch', async () => {
  for (const handler of ['        _logger.LogError(e, "x");\n        return;', '        Log.Error(e, "x");\n        throw;', '        Console.WriteLine(e);\n        Retry();', '        Retry();']) {
    assert.ok(!(await catchRules(catching(handler))).includes('log-only-catch'), handler);
  }
});

test('the gate gives a log-only-catch finding for an added C# catch holding only _logger.LogError(e, "x");', async (t) => {
  const r = repo(t, { 'src/C.cs': cs('    public void Run() { Work(); }') });
  r.write({ 'src/C.cs': catching('        _logger.LogError(e, "x");') });
  const found = all(await r.gate()).filter((f) => f.rule === 'log-only-catch');
  assert.deepEqual(found.map((f) => f.file), ['src/C.cs']);
});

test('a C# params array is counted as one parameter', async () => {
  assert.deepEqual(await paramsOf('    public void None() { }'), [['None', 0]]);
  assert.deepEqual(await paramsOf('    public void Only(params int[] xs) { }'), [['Only', 1]]);
  assert.deepEqual(await paramsOf('    public void After(int a, params int[] xs) { }'), [['After', 2]]);
  assert.deepEqual(await paramsOf('    public void Mixed(int a, int b = 1, int c = 2, params int[] d) { }'), [['Mixed', 4]]);
});

test('a C# method with a params array is held to the parameter limit at its value and fails just past it', async (t) => {
  const limit = DEFAULT_LIMITS.function.params;
  const names = (n) => Array.from({ length: n }, (_, i) => `int p${i}`).join(', ');
  const method = (name, plain) => `    public void ${name}(${names(plain)}, params int[] rest) { Work(); }`;
  const r = repo(t, { 'src/C.cs': cs('    public void Keep() { Work(); }') });
  r.write({ 'src/C.cs': cs(`${method('AtLimit', limit - 1)}\n${method('PastLimit', limit)}`) });
  const over = (await r.gate()).violations.filter((v) => v.rule === 'params');
  assert.deepEqual(over.map((v) => [v.name, v.value]), [['PastLimit', limit + 1]]);
});

test('an added @SuppressWarnings comment counts as a suppression in a file that parses', async (t) => {
  const r = repo(t, { 'src/a.js': 'export const one = 1;\n', 'src/b.ts': 'export const two = 2;\n', 'src/C.cs': cs('    public void Keep() { Work(); }') });
  r.write({
    'src/a.js': '// @SuppressWarnings("unchecked")\nexport const one = 1;\n',
    'src/b.ts': 'export const two = 2;\n// @SuppressWarnings("unused")\n',
    'src/C.cs': `// @SuppressWarnings("unchecked")\n${cs('    public void Keep() { Work(); }')}`,
  });
  assert.deepEqual(suppressionLines(await r.gate()).sort(), [['src/C.cs', 1], ['src/a.js', 1], ['src/b.ts', 2]]);
});

test('an added # pylint: skip-file counts as a suppression', async (t) => {
  const r = repo(t, { 'pkg/a.py': 'def one():\n    return 1\n' });
  r.write({ 'pkg/a.py': '# pylint: skip-file\n\n\ndef one():\n    return 1\n' });
  assert.deepEqual(suppressionLines(await r.gate()), [['pkg/a.py', 1]]);
});

test('each added suppression line counts once, and a change with none has no suppression', async (t) => {
  const r = repo(t, { 'src/a.js': 'export const one = 1;\n', 'pkg/a.py': 'def one():\n    return 1\n' });
  r.write({ 'src/a.js': 'export const one = 2;\n', 'pkg/a.py': 'def one():\n    return 2\n' });
  assert.deepEqual(suppressionLines(await r.gate()), [], 'a change with no suppression has none');
  r.write({ 'src/a.js': '// @SuppressWarnings("a")\n// @SuppressWarnings("b")\nexport const one = 1;\n', 'pkg/a.py': '# pylint: skip-file\n\n\ndef one():\n    return 1\n' });
  assert.deepEqual(suppressionLines(await r.gate()).sort(), [['pkg/a.py', 1], ['src/a.js', 1], ['src/a.js', 2]]);
});

test('a @SuppressWarnings or # pylint: skip-file that was already in the file before the change is not counted', async (t) => {
  const r = repo(t, { 'src/a.js': '// @SuppressWarnings("unchecked")\nexport const one = 1;\n', 'pkg/a.py': '# pylint: skip-file\n\n\ndef one():\n    return 1\n' });
  r.write({ 'src/a.js': '// @SuppressWarnings("unchecked")\nexport const one = 2;\n', 'pkg/a.py': '# pylint: skip-file\n\n\ndef one():\n    return 2\n' });
  assert.deepEqual(suppressionLines(await r.gate()), []);
});

// A C# file whose #if splits a declaration or an expression: the parser reads the build that keeps each conditional's first branch, so the
// rest of the file is scored, and a change to a branch it left out is still unanalyzed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { firstBranches } from '../scripts/lib/quality/csharp-preprocess.mjs';
import { parseSource } from '../scripts/lib/quality/parse.mjs';
import { qualityGate } from '../scripts/lib/quality/gate.mjs';
import { limitsFor } from '../scripts/lib/quality/limits.mjs';
import { listFiles, snapshotTree } from '../scripts/lib/git-tree.mjs';
import { makeRepo, writeFiles } from './helpers.mjs';

// An #if inside a type parameter list, which the grammar cannot follow as written.
const VARIANT = 'namespace N {\n  public interface IBox<\n#if HAVE_VARIANCE\n    out\n#endif\n    T> {\n    T Get();\n  }\n}\n';
// An #if that picks one of two calls inside a return statement, then a method of its own.
const CHOSEN = [
  'namespace N {',
  '  public static class Reads {',
  '    public static int Read(bool fast) {',
  '      return fast ? 1 :',
  '#if NET6',
  '        Modern();',
  '#else',
  '        Legacy();',
  '#endif',
  '    }',
  '    public static int Other() { return 2; }',
  '    static int Modern() { return 3; }',
  '    static int Legacy() { return 4; }',
  '  }',
  '}',
  '',
].join('\n');

test('the first branch of each conditional is kept, the rest is blanked, and every line and column stays where it was', () => {
  const text = 'a\n#if A\nb\n#elif B\nc\n#else\nd\n#endif\n  e\r\n#if X\n#if Y\nf\n#else\ng\n#endif\n#else\nh\n#endif\n';
  const { text: first, dropped } = firstBranches(text);
  const lines = first.split('\n');
  assert.equal(lines.length, text.split('\n').length);
  assert.deepEqual(lines.map((l, i) => l.length === text.split('\n')[i].length), lines.map(() => true));
  assert.deepEqual(lines.map((l) => l.trim()).filter(Boolean), ['a', 'b', 'e', 'f']);
  assert.equal(lines[8], '  e\r');
  assert.deepEqual(dropped, [[5, 5], [7, 7], [14, 14], [17, 17]]);
});

test('an #else or #endif with no #if, and a # that only starts a word, change nothing', () => {
  const text = 'a\n#else\nb\n#endif\nc\n#iffy\n#region R\n#endregion\n';
  const { text: first, dropped } = firstBranches(text);
  assert.deepEqual(first.split('\n').map((l) => l.trim()), ['a', '', 'b', '', 'c', '#iffy', '#region R', '#endregion', '']);
  assert.deepEqual(dropped, []);
});

test('a C# file the parser cannot follow as written is parsed as its first branches, with the left-out branches as unread lines', async () => {
  assert.deepEqual((await parseSource('IBox.cs', VARIANT)).errors, []);
  assert.deepEqual((await parseSource('Reads.cs', CHOSEN)).errors, [[8, 8]]);
});

test('a C# file the parser follows as written, and a file in another language, are parsed as written', async () => {
  const plain = 'namespace N {\n#if A\n  class X { }\n#else\n  class Y { }\n#endif\n}\n';
  const parsed = await parseSource('Plain.cs', plain);
  assert.deepEqual(parsed.errors, []);
  assert.ok(parsed.tree.rootNode.text.includes('class Y'), 'both branches are read');
  assert.ok((await parseSource('a.js', 'export const x = (;\n')).errors.length > 0);
});

async function gateOn(t, before, after) {
  const dir = makeRepo(t, before);
  const from = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
  writeFiles(dir, after);
  const to = snapshotTree(dir);
  return qualityGate(dir, { from, to, limits: limitsFor('pr'), scope: 'pr', now: '2031-01-01T00:00:00Z', repoFiles: listFiles(dir, to) });
}

test('a change to the code around a split #if is scored, and a change inside a branch left out is unanalyzed', async (t) => {
  for (const [from, to] of [['return fast ? 1 :', 'return fast ? 7 :'], ['Modern();', 'Modern() + 0;'], ['return 2;', 'return 5;']]) {
    const scored = await gateOn(t, { 'src/Reads.cs': CHOSEN }, { 'src/Reads.cs': CHOSEN.replace(from, to) });
    assert.deepEqual(scored.unanalyzed, [], `${to} is scored`);
  }
  const inside = await gateOn(t, { 'src/Reads.cs': CHOSEN }, { 'src/Reads.cs': CHOSEN.replace('Legacy();\n#endif', 'Legacy() + 0;\n#endif') });
  assert.deepEqual(inside.unanalyzed.map((u) => u.file), ['src/Reads.cs']);
});

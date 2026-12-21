// What the new checks cost on input a project controls: a class hierarchy and a type name with `$` in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { depthFinder } from '../scripts/lib/quality/inheritance.mjs';
import { typeIndex } from '../scripts/lib/quality/type-index.mjs';

// A ladder of classes with two bases each: B<i> and C<i> both extend B<i-1> and C<i-1>. Followed line by line it has 2^levels lines.
function ladder(levels) {
  const classes = new Map();
  for (const side of ['B', 'C']) classes.set(`${side}0`, { file: 'a.py', line: classes.size + 1, bases: [] });
  for (let i = 1; i <= levels; i += 1) {
    for (const side of ['B', 'C']) classes.set(`${side}${i}`, { file: 'a.py', line: classes.size + 1, bases: [`B${i - 1}`, `C${i - 1}`] });
  }
  let lookups = 0;
  const find = async (name) => { lookups += 1; return classes.get(name) ?? null; };
  return { top: classes.get(`B${levels}`), find, lookups: () => lookups };
}

test('inheritance depth follows each class of a two-base ladder once, however many lines reach it', async () => {
  const { top, find, lookups } = ladder(40);
  assert.equal(await depthFinder(find)(top), 40);
  assert.ok(lookups() <= 4 * 41, `${lookups()} lookups for 82 classes`);
});

test('inheritance depth still stops on a cyclic hierarchy', async () => {
  const classes = { A: { file: 'a.py', line: 1, bases: ['B'] }, B: { file: 'a.py', line: 2, bases: ['A'] } };
  assert.equal(await depthFinder(async (name) => classes[name])(classes.A), 2, 'A, then B, then A again ends the line');
});

test('a type whose name holds `$` is found in the file that declares it', async () => {
  const texts = new Map([['src/base.ts', 'export class Foo$Bar {\n  run(): number {\n    return 1;\n  }\n}\n'], ['src/use.ts', 'export const x = 1;\n']]);
  const found = await typeIndex(texts, () => 'js').find('Foo$Bar', 'src/use.ts', 'js');
  assert.equal(found?.file, 'src/base.ts');
});

// The moves of the rule-by-rule audit of 2026-12-17 (benchmarks/quality/records/audit-2026-12-17.md) between failing and advice: each
// test holds the good change the rule used to fail quiet, or as advice, and beside it the defect the rule is for, which still fails.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { qualityGate } from '../scripts/lib/quality/gate.mjs';
import { DEFAULT_LIMITS } from '../scripts/lib/quality/limits.mjs';
import { listFiles, snapshotTree } from '../scripts/lib/git-tree.mjs';

function repo(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'somi-audit-moves-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, encoding: 'utf8' });
  const write = (file, text) => { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), text); };
  git('init', '-q');
  for (const [file, text] of Object.entries(files)) write(file, text);
  git('add', '-A');
  git('commit', '-qm', 'base');
  return { dir, git, write };
}

async function gate(r) {
  const from = r.git('rev-parse', 'HEAD').trim();
  const to = snapshotTree(r.dir);
  return qualityGate(r.dir, { from, to, limits: DEFAULT_LIMITS, now: '2031-01-01T00:00:00Z', repoFiles: listFiles(r.dir, to) });
}

// The findings of one rule, as [place, name or line] pairs.
const placed = (result, rule) => [
  ...result.violations.filter((f) => f.rule === rule).map((f) => ['fails', f.name ?? f.line]),
  ...result.warnings.filter((f) => f.rule === rule).map((f) => ['advice', f.name ?? f.line]),
];
const names = (n, prefix = 'p') => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

// ------------------------------------------------------------------------------------------------------------------------- params

test('a new function of 5 parameters passes and one of 6 fails, in JavaScript and Python', async (t) => {
  const js = (name, n) => `export function ${name}(${names(n).join(', ')}) {\n  return [${names(n).join(', ')}];\n}\n`;
  const py = (name, n) => `def ${name}(${names(n).join(', ')}):\n    return [${names(n).join(', ')}]\n`;
  const r = repo(t, { 'README.md': 'x\n' });
  r.write('src/calls.js', `${js('five', 5)}${js('six', 6)}`);
  r.write('src/calls.py', `${py('five', 5)}\n\n${py('six', 6)}`);
  assert.deepEqual(placed(await gate(r), 'params'), [['fails', 'six'], ['fails', 'six']]);
});

test('a test\'s parameters are not counted: seven fixtures, a parametrized test and an xunit theory all pass', async (t) => {
  const r = repo(t, { 'README.md': 'x\n' });
  r.write('tests/test_fixtures.py', `def test_many(${names(7, 'fixture').join(', ')}):\n    assert fixture0\n\n\nclass TestShape:\n    def test_case(self, ${names(7).join(', ')}):\n        assert p0\n`);
  r.write('tests/cases.test.js', `import { test } from 'node:test';\nconst run = (${names(7).join(', ')}) => [${names(7).join(', ')}];\ntest('cases', () => run(${names(7).map((_, i) => i).join(', ')}));\n`);
  r.write('src/Shop.Tests/PriceTests.cs', `public class PriceTests\n{\n    [Theory]\n    public void Adds(int a, int b, int c, int d, int e, int f, int g)\n    {\n        Assert.Equal(a, b + c + d + e + f + g);\n    }\n}\n`);
  const result = await gate(r);
  assert.deepEqual([...placed(result, 'params'), ...placed(result, 'options')], []);
});

// -------------------------------------------------------------------------------------------------------------------------- lines

// A function of `n` lines of code: its header, n - 2 statements and its closing brace, with no branch in it.
const long = (name, n, first = 0) => `export function ${name}(xs) {\n${Array.from({ length: n - 2 }, (_, i) => `  xs.push(${first + i});\n`).join('')}}\n`;
// The same function with `more` statements added at its end, so its old lines stay where they were.
const grown = (name, n, more) => `export function ${name}(xs) {\n${Array.from({ length: n - 2 + more }, (_, i) => `  xs.push(${i});\n`).join('')}}\n`;

test('a new function over 60 lines fails', async (t) => {
  const r = repo(t, { 'README.md': 'x\n' });
  r.write('src/long.js', long('fresh', 70));
  assert.deepEqual(placed(await gate(r), 'lines'), [['fails', 'fresh']]);
});

test('an old function of 55 lines grown to 65 by 10 added lines is advice, and one grown by 45 still fails', async (t) => {
  const r = repo(t, { 'src/near.js': long('near', 55), 'src/big.js': long('big', 55) });
  r.write('src/near.js', grown('near', 55, 10));
  r.write('src/big.js', grown('big', 55, 45));
  const result = await gate(r);
  assert.deepEqual(placed(result, 'lines').sort(), [['advice', 'near'], ['fails', 'big']]);
  assert.deepEqual(result.violations.find((v) => v.name === 'big')?.limit, 95, 'the limit it failed is its old length plus growth.lines');
});

test('an old function already over 60 that grows by 40 lines or fewer is advice, and by more fails', async (t) => {
  const r = repo(t, { 'src/a.js': long('a', 70), 'src/b.js': long('b', 70) });
  r.write('src/a.js', grown('a', 70, 40));
  r.write('src/b.js', grown('b', 70, 41));
  assert.deepEqual(placed(await gate(r), 'lines').sort(), [['advice', 'a'], ['fails', 'b']]);
});

// ------------------------------------------------------------------------------------------------------------ classes and interfaces

const methods = (n) => Array.from({ length: n }, (_, i) => `  m${i}() {\n    return ${i};\n  }\n`).join('');
const klass = (name, n) => `export class ${name} {\n${methods(n)}}\n`;

test('a new class of 21 methods fails, and an old class of 20 grown to 21 is advice', async (t) => {
  const r = repo(t, { 'src/old.js': klass('Old', 20) });
  r.write('src/old.js', klass('Old', 21));
  r.write('src/fresh.js', klass('Fresh', 21));
  assert.deepEqual(placed(await gate(r), 'class-methods').sort(), [['advice', 'Old'], ['fails', 'Fresh']]);
});

test('an old class already over 20 methods that gains one is advice, and one left as it was is not reported', async (t) => {
  const r = repo(t, { 'src/wide.js': klass('Wide', 25), 'src/same.js': klass('Same', 25) });
  r.write('src/wide.js', klass('Wide', 26));
  r.write('src/same.js', klass('Same', 25).replace('return 0;', 'return -1;'));
  assert.deepEqual(placed(await gate(r), 'class-methods'), [['advice', 'Wide']]);
});

// A class of about `n` lines of code in one method with no branches.
const tall = (name, n) => `export class ${name} {\n  run(xs) {\n${Array.from({ length: n }, (_, i) => `    xs.push(${i});\n`).join('')}  }\n}\n`;

test('a new class over 400 lines fails, and an old class that crosses 400 is advice', async (t) => {
  const r = repo(t, { 'src/old.js': tall('Old', 390) });
  r.write('src/old.js', tall('Old', 410));
  r.write('src/fresh.js', tall('Fresh', 410));
  assert.deepEqual(placed(await gate(r), 'class-lines').sort(), [['advice', 'Old'], ['fails', 'Fresh']]);
});

const iface = (name, n) => `export interface ${name} {\n${Array.from({ length: n }, (_, i) => `  m${i}(): void;\n`).join('')}}\n`;

test('a new interface of 16 members fails, and an old one of 15 grown to 16 is advice', async (t) => {
  const r = repo(t, { 'src/old.ts': iface('Old', 15) });
  r.write('src/old.ts', iface('Old', 16));
  r.write('src/fresh.ts', iface('Fresh', 16));
  assert.deepEqual(placed(await gate(r), 'interface-members').sort(), [['advice', 'Old'], ['fails', 'Fresh']]);
});

// ---------------------------------------------------------------------------------------------------------------------------- CSS

test('an ID selector, !important and a long compound selector are advice, and nesting too deep still fails', async (t) => {
  const r = repo(t, { 'README.md': 'x\n' });
  r.write('src/app.css', '#root {\n  margin: 0;\n}\n.a {\n  color: red !important;\n}\n.a .b .c .d {\n  color: blue;\n}\n.e {\n  .f {\n    .g {\n      .h {\n        color: red;\n      }\n    }\n  }\n}\n');
  const result = await gate(r);
  assert.deepEqual(['css-ids', 'css-important', 'css-compound', 'css-nesting'].map((rule) => placed(result, rule)), [
    [['advice', 1]], [['advice', 4]], [['advice', 7]], [['fails', 13]],
  ]);
});

test('!important in a reduced-motion block is not reported at all, and outside it is still advice', async (t) => {
  const r = repo(t, { 'README.md': 'x\n' });
  r.write('src/motion.css', '@media (prefers-reduced-motion: reduce) {\n  *, ::before, ::after {\n    transition-duration: 0s !important;\n  }\n}\n@media (max-width: 600px) {\n  .x {\n    color: red !important;\n  }\n}\n');
  assert.deepEqual(placed(await gate(r), 'css-important'), [['advice', 7]]);
});

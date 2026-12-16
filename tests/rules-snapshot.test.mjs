import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CLI, makeRepo, somi, writeFiles } from './helpers.mjs';

// The staged workflow guards a milestone's rule tests with `somi rules`, which needs no POSIX tool, so the check runs in PowerShell (#82).
const hex = (file) => Buffer.from(file, 'utf8').toString('hex');
const keep = (dir, file) => somi(dir, ['rules', '--keep', '--hex', hex(file)]);
const same = (dir, file) => somi(dir, ['rules', '--same', '--hex', hex(file)]);

test('an unchanged rule file passes, and a changed one fails by exit code', (t) => {
  const dir = makeRepo(t, { 'test/rules.test.mjs': 'one\n' });
  assert.equal(somi(dir, ['rules', '--keep', '--', 'test/rules.test.mjs']).status, 0);
  const r = somi(dir, ['rules', '--same', '--', 'test/rules.test.mjs']);
  assert.equal(r.status, 0, r.stdout);
  assert.equal(r.json.same, true);
  fs.writeFileSync(path.join(dir, 'test/rules.test.mjs'), 'one!\n');
  const changed = somi(dir, ['rules', '--same', '--', 'test/rules.test.mjs']);
  assert.equal(changed.status, 1);
  assert.match(changed.json.reason, /differs/);
});

test('a change of one byte that keeps the length still fails', (t) => {
  const dir = makeRepo(t, { 'r.test.mjs': 'abc\n' });
  assert.equal(keep(dir, 'r.test.mjs').status, 0);
  fs.writeFileSync(path.join(dir, 'r.test.mjs'), 'abd\n');
  assert.equal(same(dir, 'r.test.mjs').status, 1);
});

test('a missing snapshot, a deleted rule file and an unreadable snapshot all fail closed', (t) => {
  const dir = makeRepo(t, { 'r.test.mjs': 'x\n' });
  const missing = same(dir, 'r.test.mjs');
  assert.equal(missing.status, 1);
  assert.match(missing.json.reason, /snapshot is missing or unreadable/);

  assert.equal(keep(dir, 'r.test.mjs').status, 0);
  const snapshot = path.join(dir, '.git', 'somi-rules-r.test.mjs');
  assert.ok(fs.existsSync(snapshot));
  fs.rmSync(snapshot);
  fs.mkdirSync(snapshot);
  assert.equal(same(dir, 'r.test.mjs').status, 1, 'a snapshot that cannot be read as a file fails');
  fs.rmSync(snapshot, { recursive: true });

  assert.equal(keep(dir, 'r.test.mjs').status, 0);
  fs.rmSync(path.join(dir, 'r.test.mjs'));
  const gone = same(dir, 'r.test.mjs');
  assert.equal(gone.status, 1);
  assert.match(gone.json.reason, /rule file is missing/);
});

test('keeping a file that does not exist fails, so the workflow does not guard it', (t) => {
  const dir = makeRepo(t);
  const r = keep(dir, 'nope.test.mjs');
  assert.equal(r.status, 1);
  assert.equal(r.json.kept, false);
});

test('paths with spaces, quotes and shell characters work through --hex', (t) => {
  const names = ["test/it's.test.mjs", 'test/my rules.test.mjs', 'test/$(x)`"ü.test.mjs'];
  const dir = makeRepo(t, Object.fromEntries(names.map((n) => [n, `${n}\n`])));
  for (const n of names) {
    assert.equal(keep(dir, n).status, 0, n);
    assert.equal(same(dir, n).status, 0, n);
    fs.appendFileSync(path.join(dir, n), 'changed\n');
    assert.equal(same(dir, n).status, 1, n);
  }
});

test('the snapshot lives where git says, so a linked worktree works', (t) => {
  const dir = makeRepo(t, { 'r.test.mjs': 'x\n' });
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), 'somi-wt-'));
  t.after(() => fs.rmSync(wt, { recursive: true, force: true }));
  fs.rmSync(wt, { recursive: true });
  execFileSync('git', ['worktree', 'add', '-q', '--detach', wt], { cwd: dir, stdio: 'ignore' });
  assert.ok(fs.statSync(path.join(wt, '.git')).isFile());
  assert.equal(keep(wt, 'r.test.mjs').status, 0);
  assert.equal(same(wt, 'r.test.mjs').status, 0);
});

test('outside a repository the comparison fails rather than passes', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'somi-norepo-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  writeFiles(dir, { 'r.test.mjs': 'x\n' });
  const r = somi(dir, ['rules', '--same', '--', 'r.test.mjs'], { env: { GIT_CEILING_DIRECTORIES: path.dirname(dir) } });
  assert.equal(r.status, 1);
});

test('a malformed call is refused', (t) => {
  const dir = makeRepo(t);
  for (const args of [['rules'], ['rules', '--keep'], ['rules', '--keep', '--same', '--', 'a'], ['rules', '--same', '--hex', 'zz'], ['rules', '--same', '--', 'a', 'b']]) {
    assert.equal(somi(dir, args).status, 64, args.join(' '));
  }
});

test('the commands the workflow writes run unchanged in a shell', (t) => {
  if (process.platform === 'win32') return;
  const file = "test/it's a $(rule)`.test.mjs";
  const dir = makeRepo(t, { [file]: 'x\n' });
  const cli = `"${process.execPath}" "${CLI}"`;
  const run = (args) => spawnSync(`${cli} rules ${args} --hex ${hex(file)}`, { cwd: dir, shell: true, encoding: 'utf8' });
  assert.equal(run('--keep').status, 0);
  assert.equal(run('--same').status, 0);
  fs.appendFileSync(path.join(dir, file), 'y\n');
  assert.equal(run('--same').status, 1);
});

const audit = (dir, file) => somi(dir, ['rules', '--audit', '--hex', hex(file)]);
const ARIA = [
  "test('a disabled item cannot be chosen', () => {",
  "  render(<Menu items={[]} />);",
  "  expect(screen.getByRole('menuitem')).toBeDisabled();",
  '});',
  '',
].join('\n');

// A stage may fix a frozen rule file (an ARIA assertion that targets the attribute the control uses, a fixture that renders its
// label), and the run reconciles it instead of stopping. The fixed half refuses any change that checks less.
test('an audit keeps a change that holds every test and assertion, and prints the diff for the reviewer', (t) => {
  const dir = makeRepo(t, { 'r.test.jsx': ARIA });
  assert.equal(keep(dir, 'r.test.jsx').status, 0);
  fs.writeFileSync(path.join(dir, 'r.test.jsx'), ARIA.replace('.toBeDisabled()', ".toHaveAttribute('aria-disabled', 'true')").replace('});', "  expect(screen.queryByRole('listbox')).toBeNull();\n});"));
  const r = audit(dir, 'r.test.jsx');
  assert.equal(r.status, 0, r.stdout);
  assert.deepEqual([r.json.before.assertions, r.json.after.assertions], [1, 2]);
  assert.match(r.json.diff, /\+.*aria-disabled/);
  assert.equal(same(dir, 'r.test.jsx').status, 1, 'an audit keeps no copy: the file still differs until --keep');
});

test('an audit refuses a change that drops an assertion, drops a test, or turns one off', (t) => {
  const two = `${ARIA}${ARIA.replace('a disabled item', 'an empty list')}`;
  for (const [weaker, reason] of [
    [two.replace("  expect(screen.getByRole('menuitem')).toBeDisabled();\n", ''), /fewer assertions/],
    [ARIA.replace('a disabled item', 'only one'), /fewer test cases/],
    [two.replace("test('an empty list", "test.skip('an empty list"), /more tests turned off/],
  ]) {
    const dir = makeRepo(t, { 'r.test.jsx': two });
    assert.equal(keep(dir, 'r.test.jsx').status, 0);
    fs.writeFileSync(path.join(dir, 'r.test.jsx'), weaker);
    const r = audit(dir, 'r.test.jsx');
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.json.reason, reason);
  }
});

test('an audit counts Python and C# tests too, and fails closed with no snapshot', (t) => {
  const py = 'def test_a():\n    assert f(1) == 2\n\ndef test_b():\n    assert f(2) == 3\n';
  const dir = makeRepo(t, { 'test_r.py': py, 'RTests.cs': '[Fact]\npublic void A() { Assert.Equal(2, F(1)); }\n' });
  const none = audit(dir, 'test_r.py');
  assert.equal(none.status, 2, 'no copy kept yet: no verdict, and still not a pass');
  assert.match(none.json.reason, /snapshot is missing/);
  assert.equal(keep(dir, 'test_r.py').status, 0);
  fs.writeFileSync(path.join(dir, 'test_r.py'), py.replace('def test_b', '@pytest.mark.skip\ndef test_b'));
  assert.match(audit(dir, 'test_r.py').json.reason, /turned off/);
  assert.equal(keep(dir, 'RTests.cs').status, 0);
  fs.writeFileSync(path.join(dir, 'RTests.cs'), '[Fact]\npublic void A() { }\n');
  assert.match(audit(dir, 'RTests.cs').json.reason, /fewer assertions/);
});

test('an audit that cannot judge, run outside the repository or with the rule file gone, exits 2 and never 1', (t) => {
  // On a live run the check runner audited from the plugin's folder, and that failure was taken for a refusal.
  const dir = makeRepo(t, { 'r.test.mjs': "test('a', () => { expect(1).toBe(1); });\n" });
  assert.equal(keep(dir, 'r.test.mjs').status, 0);
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'somi-norepo-'));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  assert.equal(audit(outside, 'r.test.mjs').status, 2);
  fs.rmSync(path.join(dir, 'r.test.mjs'));
  const gone = audit(dir, 'r.test.mjs');
  assert.equal(gone.status, 2);
  assert.match(gone.json.reason, /rule file is missing/);
});

test('an audit takes skip and todo for turned-off tests only on a test, never in the data a test checks', (t) => {
  // A stricter change that read a page's skip and a record's todo was refused as turning tests off, and the run stopped on it.
  const file = "test('a', () => {\n  assert.equal(f(1), 1);\n});\n";
  const dir = makeRepo(t, { 'r.test.mjs': file });
  assert.equal(keep(dir, 'r.test.mjs').status, 0);
  fs.writeFileSync(path.join(dir, 'r.test.mjs'), file.replace('});', "  assert.equal(page({ skip: 0, limit: 5 }).todo, 1);\n  assert.equal(list.skip(2).only, 3);\n});"));
  const r = audit(dir, 'r.test.mjs');
  assert.equal(r.status, 0, r.stdout);
  assert.deepEqual([r.json.before.skips, r.json.after.skips, r.json.after.assertions], [0, 0, 3]);
});

test('an audit still refuses a skip through the test context, an options variable, a computed skip or an escaped title', (t) => {
  const file = "test('a', () => {\n  assert.equal(f(1), 1);\n});\n";
  for (const [label, changed] of [
    ['t.skip()', file.replace('() => {', '(t) => {\n  t.skip();')],
    ['this.skip()', file.replace('() => {', 'function () {\n  this.skip();')],
    ['options variable', "const o = { skip: true };\n" + file.replace("test('a', ", "test('a', o, ")],
    ['computed skip', file.replace("test('a', ", "test('a', { skip: process.platform === 'win32' }, ")],
    ['escaped title', file.replace("test('a', ", "test('it\\'s a', { skip: true }, ")],
    ['todo reason', file.replace("test('a', ", "test('a', { todo: 'later' }, ")],
    ['numeric skip', file.replace("test('a', ", "test('a', { skip: 1 }, ")],
  ]) {
    const dir = makeRepo(t, { 'r.test.mjs': file });
    assert.equal(keep(dir, 'r.test.mjs').status, 0);
    fs.writeFileSync(path.join(dir, 'r.test.mjs'), changed);
    const r = audit(dir, 'r.test.mjs');
    assert.equal(r.status, 1, `${label}: ${r.stdout}`);
    assert.match(r.json.reason, /turned off/, label);
  }
});

test('rules takes exactly one of --keep, --same and --audit', (t) => {
  const dir = makeRepo(t, { 'r.test.mjs': 'x\n' });
  const both = somi(dir, ['rules', '--keep', '--audit', '--', 'r.test.mjs']);
  assert.notEqual(both.status, 0);
  assert.match(both.stdout + both.stderr, /one of --keep, --same or --audit/);
});

test('an audit refuses a change too large to show whole, so a weakened assertion cannot hide past the cut', (t) => {
  const file = "test('forbidden', () => {\n  expect(status()).toBe(403);\n});\n";
  const dir = makeRepo(t, { 'r.test.mjs': file });
  assert.equal(keep(dir, 'r.test.mjs').status, 0);
  const padding = Array.from({ length: 700 }, (_, i) => `const fixture${i} = { id: ${i}, name: 'a fixture of some length' };\n`).join('');
  fs.writeFileSync(path.join(dir, 'r.test.mjs'), padding + file.replace('403', '200'));
  const r = audit(dir, 'r.test.mjs');
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.json.reason, /too large to show whole/);
});

test('an audit refuses a NUL byte that would make the diff binary, and counts node:test and vitest skip options', (t) => {
  const file = "test('forbidden', () => {\n  expect(status()).toBe(403);\n});\n";
  for (const [weaker, reason] of [
    [`// \0\n${file.replace('403', '200')}`, /NUL byte/],
    [file.replace("test('forbidden', ", "test('forbidden', { skip: true }, "), /turned off/],
    [file.replace("test('forbidden', ", "test('forbidden', { todo: true }, "), /turned off/],
    [file.replace("test('forbidden'", "test.skipIf(true)('forbidden'"), /turned off/],
  ]) {
    const dir = makeRepo(t, { 'r.test.mjs': file });
    assert.equal(keep(dir, 'r.test.mjs').status, 0);
    fs.writeFileSync(path.join(dir, 'r.test.mjs'), weaker);
    const r = audit(dir, 'r.test.mjs');
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.json.reason, reason);
  }
});

test('an audit refuses a rule file replaced by a link, and a skip key anywhere in the options counts', (t) => {
  const file = "test('forbidden', () => {\n  expect(status()).toBe(403);\n});\n";
  const dir = makeRepo(t, { 'r.test.mjs': file, 'weak.mjs': file.replace('403', '200') });
  assert.equal(keep(dir, 'r.test.mjs').status, 0);
  fs.rmSync(path.join(dir, 'r.test.mjs'));
  fs.symlinkSync('weak.mjs', path.join(dir, 'r.test.mjs'));
  const linked = audit(dir, 'r.test.mjs');
  assert.equal(linked.status, 1, linked.stdout);
  assert.match(linked.json.reason, /not a regular file/);
  assert.equal(same(dir, 'r.test.mjs').status, 1, 'and the comparison fails closed on it');
  assert.equal(keep(dir, 'r.test.mjs').status, 1, 'and no copy is made through it');
  for (const option of ["{ timeout: 500, skip: true }, ", "{ 'skip': true }, "]) {
    const d = makeRepo(t, { 'r.test.mjs': file });
    assert.equal(keep(d, 'r.test.mjs').status, 0);
    fs.writeFileSync(path.join(d, 'r.test.mjs'), file.replace("test('forbidden', ", `test('forbidden', ${option}`));
    assert.match(audit(d, 'r.test.mjs').json.reason, /turned off/, option);
  }
});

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

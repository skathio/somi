import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeRepo, somi } from './helpers.mjs';

// Outside any repository, so help is shown to agents that call it from anywhere.
function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'somi-help-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const commandsNamedByRefusal = (stderr) => stderr.match(/somi takes (.+);/)[1].replace(' or ', ', ').split(', ');

test('--help and -h list every command the CLI takes, with the exit codes, outside a repository', (t) => {
  const dir = scratch(t);
  const names = commandsNamedByRefusal(somi(dir, ['nope']).stderr);
  assert.equal(names.length, 18);
  for (const flag of ['--help', '-h', 'help']) {
    const r = somi(dir, [flag]);
    assert.equal(r.status, 0, r.stderr);
    for (const name of names) assert.match(r.stdout, new RegExp(`^somi ${name}\\b`, 'm'), `${flag} misses ${name}`);
    assert.match(r.stdout, /Exit codes: 0 done/);
  }
});

test('<command> --help shows only that command, without needing a repository or running it', (t) => {
  const dir = scratch(t);
  for (const args of [['review', '--help'], ['review', '--record', '-h'], ['help', 'review']]) {
    const r = somi(dir, args);
    assert.equal(r.status, 0, r.stderr);
    const lines = r.stdout.split('\n').filter((l) => l.startsWith('somi '));
    assert.equal(lines.length, 2);
    assert.ok(lines.every((l) => l.startsWith('somi review')));
  }
  for (const command of ['doctor', 'launch', 'plan', 'brief']) {
    const r = somi(dir, [command, '--help'], { input: '' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, new RegExp(`^somi ${command}\\b`));
  }
});

test('help for an unknown name shows every command', (t) => {
  const r = somi(scratch(t), ['help', 'nope']);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^somi route/m);
  assert.match(r.stdout, /^somi launch/m);
});

test('an unknown command or none at all is still refused, and points at --help', (t) => {
  const dir = scratch(t);
  for (const args of [[], ['nope'], ['--nope']]) {
    const r = somi(dir, args);
    assert.equal(r.status, 64);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /`somi --help` shows how/);
  }
});

test('launch passes a help flag after the host on to the host, and only takes one right after launch', (t) => {
  const dir = scratch(t);
  const r = somi(dir, ['launch', 'vim', '--help']);
  assert.equal(r.status, 64);
  assert.match(r.stderr, /launch takes claude or copilot/);
});

test('a help flag after -- belongs to the request, not to the CLI', (t) => {
  const dir = makeRepo(t);
  const r = somi(dir, ['route', '--', '--help']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.json, 'route answers with its JSON advice, not the help text');
});

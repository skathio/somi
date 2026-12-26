// The offer to download clang-tidy: made at the end of a turn that changed C++ and by `somi setup`, once a session, until the user says yes or no.
// Nothing here downloads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, makeRepo, writeFiles } from './helpers.mjs';
import { commitAll, homeEnv, runCli, tempDir } from './lint-harness.mjs';
import { treeOf } from './lint-shipped.mjs';

const CPP = { 'src/a.cpp': 'int one() { return 1; }\n' };
const OFFER = /Ask the user whether to download it \(\d+ MB[\s\S]*Only on a yes, run `node "[^"]+somi\.mjs" linters install`[\s\S]*On a no, run `node "[^"]+somi\.mjs" linters decline`[\s\S]*If nobody is here to answer, run neither/;
const NO_BUILD = { PLANTED_NETWORK: 'down', PLANTED_PLATFORM: 'sunos-mips', NODE_OPTIONS: `--import ${new URL('./lint-offline.mjs', import.meta.url).href}` };

function setting(t, files) {
  const [dir, home] = [makeRepo(t), tempDir(t)];
  writeFiles(dir, files);
  const own = { ...homeEnv(home), CI: '', SOMI_GLOBAL_CONFIG: '' };
  const stop = (session, env = {}) => {
    const r = spawnSync(process.execPath, [path.join(REPO, 'hooks', 'stop', 'review-due.mjs')], { cwd: dir, encoding: 'utf8', input: JSON.stringify({ hook_event_name: 'Stop', session_id: session }), env: { ...process.env, ...own, CLAUDE_PROJECT_DIR: dir, SOMI_HOST: 'claude', ...env } });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout).reason : '';
  };
  return { dir, home, stop, own, change: (n) => writeFiles(dir, { 'src/a.cpp': `int one() { return ${n}; }\n` }), run: (args, env = {}) => runCli(dir, args, { env: { ...own, ...env } }) };
}

test('a turn that changed C++ ends with the offer, once a session, and not again after a no', (t) => {
  const s = setting(t, CPP);
  assert.match(s.stop('s1'), OFFER);
  s.change(2);
  assert.doesNotMatch(s.stop('s1'), OFFER, 'once a session');
  s.change(3);
  assert.match(s.stop('s2'), OFFER, 'without an answer the next session asks');
  assert.deepEqual(treeOf(path.join(s.home, 'data')), [], 'an offer installs nothing');
  const no = s.run(['linters', 'decline']);
  assert.deepEqual([no.status, no.json], [0, { linter: 'clang-tidy', declined: true }]);
  s.change(4);
  assert.doesNotMatch(s.stop('s3'), OFFER);
  assert.equal(s.run(['setup']).json.offer, undefined, 'setup keeps to the no too');
  assert.equal(s.run(['quality', '--scope', 'commit']).json.warnings.filter((w) => w.rule === 'lint-unavailable').length, 1, 'the gate still says that C++ is not linted');
});

test('no offer is made in CI, with linting off, on a platform with no build, or for a change with no C++', (t) => {
  const file = path.join(tempDir(t), 'config.json');
  fs.writeFileSync(file, JSON.stringify({ quality: { lint: { enabled: false } } }));
  const rows = [['CI', CPP, { CI: 'true' }], ['linting off', CPP, { SOMI_GLOBAL_CONFIG: file }], ['no build', CPP, NO_BUILD], ['no C++', { 'src/a.js': 'export const one = 1;\n' }, {}]];
  for (const [name, files, env] of rows) {
    const s = setting(t, files);
    assert.doesNotMatch(s.stop('s1', env), /clang-tidy/, name);
    commitAll(s.dir);
    assert.equal(s.run(['setup'], env).json.offer, undefined, `${name}, in setup`);
  }
});

test('somi setup makes the offer in a repository that holds C++', (t) => {
  const s = setting(t, CPP);
  commitAll(s.dir);
  assert.match(s.run(['setup']).json.offer, OFFER);
});

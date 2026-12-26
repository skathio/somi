// `somi linters`: what it shows, how an install of clang-tidy fails without leaving anything behind, and what the gate and the doctor
// say while clang-tidy is not installed. The download that works is in tests/lint-clang-tidy.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO } from './helpers.mjs';
import { CPP_PLANT, homeEnv, lintFindings, lintRepo, ofRule, runCli, tempDir } from './lint-harness.mjs';
import { canRun, entries, onlyPath, treeOf, vendoredManifest } from './lint-shipped.mjs';

const INSTALL = /somi(\.mjs"?)? linters install/;

test('somi linters shows each linter, its version, where it comes from and whether it can run here', (t) => {
  const home = tempDir(t);
  const r = runCli(home, ['linters'], { env: homeEnv(home) });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.json, 'it prints JSON, as the other commands do');
  const shipped = Object.entries(vendoredManifest());
  for (const name of ['eslint', 'ruff', 'clang-tidy', 'roslynator']) {
    const [entry, ...more] = entries(r.json, name);
    assert.ok(entry && more.length === 0, `${name} is shown once`);
    const text = JSON.stringify(entry);
    assert.match(text, /\d+\.\d+/, `${name}: its version`);
    const versions = new Set(shipped.filter(([file]) => file.toLowerCase().includes(name)).map(([, e]) => e.version));
    if (versions.size > 0) assert.ok([...versions].some((v) => text.includes(v)), `${name}: the version that ships, one of ${[...versions]}`);
    assert.ok(Object.values(entry).some((v) => typeof v === 'boolean'), `${name}: whether it can run: ${text}`);
    assert.ok(Object.values(entry).filter((v) => typeof v === 'string').length >= 3, `${name}: its name, version and where it comes from: ${text}`);
  }
  assert.deepEqual(['eslint', 'ruff', 'clang-tidy'].map((name) => canRun(r.json, name)), [true, true, false], 'the shipped ones run, and clang-tidy is not installed in this home');
  assert.deepEqual(treeOf(path.join(home, 'data')), [], 'showing them installs nothing');
});

test('any other argument to somi linters exits 1 with the usage', (t) => {
  const home = tempDir(t);
  for (const args of [['update'], ['install', 'ruff'], ['install', '--force'], ['--all'], ['Install']]) {
    const r = runCli(home, ['linters', ...args], { env: homeEnv(home) });
    assert.equal(r.status, 1, args.join(' '));
    assert.match(`${r.stdout}${r.stderr}`, /somi linters\b.*\binstall/, args.join(' '));
  }
  assert.deepEqual(treeOf(home), []);
});

test('somi --help and somi linters --help show the command', (t) => {
  const home = tempDir(t);
  for (const args of [['--help'], ['linters', '--help']]) {
    const r = runCli(home, args, { env: homeEnv(home) });
    assert.equal(r.status, 0);
    assert.match(r.stdout, /^somi linters\b.*install/m);
  }
});

test('an install with a wrong hash, a failed download or an unsupported platform exits 1, says why and leaves nothing behind', (t) => {
  const rows = [
    ['bytes that are not the pinned archive', { PLANTED_NETWORK: 'tampered' }, /sha-?256|hash|checksum/i, true],
    ['a download the server refuses', { PLANTED_NETWORK: 'missing' }, /404/, true],
    ['no network', { PLANTED_NETWORK: 'down' }, /download|network|fetch|connect/i, true],
    ['a platform with no build', { PLANTED_NETWORK: 'tampered', PLANTED_PLATFORM: 'sunos-mips' }, /sunos|platform/i, false],
  ];
  for (const [name, planted, why, asks] of rows) {
    const [home, logs] = [tempDir(t), tempDir(t)];
    const log = path.join(logs, 'requests');
    fs.writeFileSync(log, '');
    const temp = path.join(home, 'tmp');
    fs.mkdirSync(temp);
    const env = { ...homeEnv(home), TMPDIR: temp, TMP: temp, TEMP: temp, ...planted, PLANTED_LOG: log, NODE_OPTIONS: `--import ${pathToFileURL(path.join(REPO, 'tests', 'lint-offline.mjs')).href}` };
    const r = runCli(home, ['linters', 'install'], { env });
    assert.equal(r.status, 1, `${name}: ${r.stdout}${r.stderr}`);
    assert.match(`${r.stdout}${r.stderr}`, why, name);
    assert.doesNotMatch(r.stderr, /^\s+at /m, `${name}: a reason, not a stack trace`);
    assert.deepEqual(treeOf(home), ['tmp'], `${name}: nothing is left behind`);
    const urls = fs.readFileSync(log, 'utf8').split('\n').filter(Boolean);
    assert.equal(urls.length > 0, asks, name);
    for (const url of urls) assert.match(url, /^https:\/\//, name);
  }
});

test('with clang-tidy not installed, a change to C++ gets one warning that names the install command, and the gate goes on', (t) => {
  const rows = [
    ['two C++ files', { 'src/a.cpp': 'int one() { return 1; }\n', 'src/b.h': 'int two();\n' }, 1, 2],
    ['no C++', { 'src/a.js': 'export const one = 1;\n' }, 0, 1],
  ];
  for (const [name, files, count, scored] of rows) {
    const r = lintRepo(t);
    r.write(files);
    for (const scope of ['commit', 'pr']) {
      const report = r.quality(scope);
      const warned = report.warnings.filter((w) => w.rule === 'lint-unavailable');
      assert.equal(warned.length, count, `${name}, ${scope}`);
      for (const w of warned) assert.match(w.message, /clang-tidy[\s\S]*linters install/, name);
      assert.deepEqual([report.ok, report.status, report.scored.files, ofRule(report, 'lint-failed')], [true, 0, scored, []], `${name}, ${scope}`);
    }
  }
  const off = lintRepo(t);
  off.write({ 'src/a.cpp': CPP_PLANT.text });
  const report = off.quality('commit', { global: { quality: { lint: { enabled: false } } } });
  assert.deepEqual([ofRule(report, 'lint-unavailable'), lintFindings(report)], [[], []], 'with linting off nothing is said');
});

test('somi doctor says clang-tidy is not installed, and how to install it', (t) => {
  const home = tempDir(t);
  const { json } = runCli(home, ['doctor', '--host', 'claude'], { env: { ...homeEnv(home), ...onlyPath(t) } });
  const said = json.warnings.filter((w) => /clang-tidy/.test(w));
  assert.equal(said.length, 1);
  assert.match(said[0], INSTALL);
});

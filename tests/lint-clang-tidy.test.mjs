// C++ linting with the real clang-tidy, which SoMi downloads on its own command and never ships. These tests run only when asked for,
// with SOMI_TEST_CLANG_TIDY=1: they install it once with `somi linters install` into a folder of their own, and fail if that does not
// work. What the gate says while it is not installed, and how an install fails, is in tests/linters-command.test.mjs and needs no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO } from './helpers.mjs';
import { CPP_PLANT, NEEDS_CLANG_TIDY, assertScopes, assertShape, homeEnv, lintFindings, lintRepo, ofRule, placed, runCli, tempDir } from './lint-harness.mjs';
import { clangTidyEnv, clangTidyHome, onlyPath, treeOf } from './lint-shipped.mjs';

test('somi linters install stores clang-tidy in the user\'s data folder, and run again it changes nothing and asks the network nothing', NEEDS_CLANG_TIDY, (t) => {
  const env = clangTidyEnv();
  const { home } = clangTidyHome();
  const stamps = () => treeOf(home).map((f) => { const s = fs.lstatSync(path.join(home, f)); return [f, s.size, s.mtimeMs, s.ino]; });
  const before = stamps();
  assert.ok(before.some(([f]) => /clang-tidy(\.exe)?$/.test(f)));
  const log = path.join(tempDir(t), 'requests');
  fs.writeFileSync(log, '');
  const again = runCli(home, ['linters', 'install'], { env: { ...env, PLANTED_NETWORK: 'down', PLANTED_LOG: log, NODE_OPTIONS: `--import ${pathToFileURL(path.join(REPO, 'tests', 'lint-offline.mjs')).href}` } });
  assert.equal(again.status, 0, again.stderr);
  assert.deepEqual(stamps(), before);
  assert.equal(fs.readFileSync(log, 'utf8'), '');
  assert.ok(!/"clang-tidy"[^}]*false/.test(runCli(home, ['linters'], { env }).stdout), 'it can run here now');
  const doctor = runCli(home, ['doctor', '--host', 'claude'], { env: { ...env, ...onlyPath(t) } }).json;
  assert.deepEqual(doctor.warnings.filter((w) => /clang-tidy/.test(w)), []);
});

test('clang-tidy: a commit and a pull request report added lines only, the whole codebase reports all, errors fail and warnings advise', NEEDS_CLANG_TIDY, (t) => assertScopes(t, { linter: 'clang-tidy', ext: '.cpp', plant: CPP_PLANT, env: clangTidyEnv() }));

test('clang-tidy reads a header as C++, and a header it cannot find is not a finding', NEEDS_CLANG_TIDY, (t) => {
  const r = lintRepo(t);
  r.write({ 'src/plant.h': CPP_PLANT.text });
  const report = r.quality('commit', { env: clangTidyEnv() });
  const found = lintFindings(report, 'clang-tidy');
  assertShape(found, { linter: 'clang-tidy', file: 'src/plant.h', plant: CPP_PLANT });
  assert.deepEqual(found.filter((f) => /clang-diagnostic/.test(f.rule)), []);
  assert.deepEqual(ofRule(report, 'lint-failed'), []);
});

test('no .clang-tidy or compile database in the repository is read', NEEDS_CLANG_TIDY, (t) => {
  const env = clangTidyEnv();
  const lint = (config) => {
    const r = lintRepo(t, config);
    r.write({ 'src/plant.cpp': CPP_PLANT.text });
    return placed(lintFindings(r.quality('commit', { env })));
  };
  const expected = lint({});
  assert.ok(expected.length > 0);
  const checks = 'Checks: "-*,modernize-use-trailing-return-type"\nWarningsAsErrors: "*"\n';
  const database = JSON.stringify([{ directory: '/nowhere', file: 'src/plant.cpp', command: 'c++ -include /nowhere/missing.h -c src/plant.cpp' }]);
  for (const config of [{ '.clang-tidy': checks }, { 'src/.clang-tidy': checks }, { 'compile_commands.json': database }, { '.clang-tidy': checks, 'build/compile_commands.json': database }, { 'compile_flags.txt': '-include\n/nowhere/missing.h\n' }]) {
    assert.deepEqual(lint(config), expected, Object.keys(config).join(', '));
  }
});

test('an installed clang-tidy that crashes or prints no report is one lint-failed violation that names it', NEEDS_CLANG_TIDY, (t) => {
  clangTidyEnv();
  const broken = tempDir(t);
  fs.cpSync(clangTidyHome().home, broken, { recursive: true });
  const programs = treeOf(broken).filter((f) => /clang-tidy(\.exe)?$/.test(f) && fs.statSync(path.join(broken, f)).isFile());
  assert.ok(programs.length > 0);
  const r = lintRepo(t);
  r.write({ 'src/a.cpp': CPP_PLANT.text, 'src/b.cpp': CPP_PLANT.text });
  for (const run of ['echo "planted crash" >&2\nexit 3', 'echo "not a report"\nexit 0']) {
    for (const f of programs) fs.writeFileSync(path.join(broken, f), `#!/bin/sh\n${run}\n`);
    const report = r.quality('commit', { env: homeEnv(broken) });
    assert.equal(report.violations.filter((v) => v.rule === 'lint-failed').length, 1, run);
    assert.match(JSON.stringify(ofRule(report, 'lint-failed')), /clang-tidy/, run);
    assert.deepEqual(lintFindings(report), [], run);
  }
});

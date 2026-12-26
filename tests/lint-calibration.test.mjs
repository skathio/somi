// The calibration behind the severities of SoMi's default lint rules: the record gives every rule that fails a change its three shares,
// none over 5%, and the scripts that measure a project count what a rule can flag, in C++ as well.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, makeRepo } from './helpers.mjs';
import { CPP_PLANT, PY_PLANT, tempDir } from './lint-harness.mjs';
import { VENDORED } from './lint-shipped.mjs';

const RECORD = fs.readFileSync(path.join(REPO, 'benchmarks', 'quality', 'records', 'calibration-2026-12-26-linters.md'), 'utf8');
const defaults = (linter) => JSON.parse(fs.readFileSync(path.join(REPO, VENDORED, linter, 'defaults.json'), 'utf8'));
const isError = ([, set]) => [set].flat()[0] === 'error';

function errorRules() {
  const { rules, typescript } = defaults('eslint');
  const eslint = [...new Set([...Object.entries(rules), ...Object.entries(typescript)].filter(isError).map(([rule]) => `lint:eslint/${rule}`))];
  return [...eslint, ...['ruff', 'clang-tidy', 'roslynator'].flatMap((linter) => defaults(linter).error.map((rule) => `lint:${linter}/${rule}`))];
}

/** The shares the record gives a rule in the row that is its own. */
function sharesOf(rule) {
  const rows = RECORD.split('\n').filter((l) => l.startsWith(`| \`${rule}\` |`));
  assert.equal(rows.length, 1, `${rule} has one row in the record`);
  return [...rows[0].matchAll(/(\d+(?:\.\d+)?)%/g)].map((m) => Number(m[1]));
}

test('the record gives every default rule that fails a change its share of product files, test files and commits, none over 5%', () => {
  const rules = errorRules();
  for (const linter of ['eslint', 'ruff', 'clang-tidy', 'roslynator']) assert.ok(rules.some((r) => r.startsWith(`lint:${linter}/`)), `${linter} has a rule that fails`);
  for (const rule of rules) {
    const shares = sharesOf(rule);
    assert.equal(shares.length, 3, rule);
    assert.ok(shares.every((s) => s <= 5), `${rule}: ${shares.join('%, ')}%`);
  }
});

function calibrate(script, dir, args, env = {}) {
  const r = spawnSync(process.execPath, [path.join(REPO, 'benchmarks', 'quality', script), dir, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });
  return { ...r, json: r.status === 0 ? JSON.parse(r.stdout) : null };
}

test('the linters\' calibration counts the product and test files and the commits each rule flags, and no file the linter cannot read', (t) => {
  const dir = makeRepo(t, { 'src/plant.py': PY_PLANT.text, 'src/quiet.py': 'ANSWER = 42\n', 'src/broken.py': 'def (:\n', 'tests/test_plant.py': PY_PLANT.text, 'docs/plant.py': PY_PLANT.text });
  const { json, stderr } = calibrate('calibrate-linters.mjs', dir, ['--corpus', 'py', '--commits', '3']);
  assert.ok(json, stderr);
  assert.deepEqual([json.at_head.files.product.all, json.at_head.files.test.all, json.at_head.unreadable], [2, 1, ['src/broken.py']]);
  const { product, test: tests } = json.at_head.flagged['lint:ruff/E711'];
  assert.deepEqual([product, tests], [1, 1], 'a file under docs/ is not scored, so it is not linted');
  assert.deepEqual(json.recent, { scored: 0, flagged: {} }, 'a first commit has no parent to compare with');
});

test('a linter that cannot run ends the calibration, since its rules would read as ones that never fire', (t) => {
  const dir = makeRepo(t, { 'src/plant.cc': CPP_PLANT.text });
  const home = tempDir(t);
  const r = calibrate('calibrate-linters.mjs', dir, ['--corpus', 'cpp'], { HOME: home, XDG_DATA_HOME: home, LOCALAPPDATA: home });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /clang-tidy/);
});

test('the gate\'s calibration reads C++: a file with a line the parser cannot follow still counts, and so do its classes', (t) => {
  const half = 'class Half {\n public:\n  int One();\n};\n\nint Broken() {\n  return @@ 3;\n}\n';
  const dir = makeRepo(t, { 'src/half.cc': half, 'src/whole.cc': 'struct Whole {\n  int x;\n};\n', 'src/half_test.cc': 'int Check() { return 1; }\n' });
  const { json, stderr } = calibrate('calibrate-checks.mjs', dir, ['--corpus', 'cpp', '--head']);
  assert.ok(json, stderr);
  assert.deepEqual([json.at_head.populations.product, json.at_head.populations.test], [2, 1]);
  assert.ok(json.at_head.flagged.unanalyzed >= 1, 'the unread line is reported');
  assert.deepEqual(json.at_head.units['class-methods'], { kind: 'class', of: 2, flagged: 0 });
});

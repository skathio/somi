// What the guides, the changelog and the calibration record say about C++, the linters and effort, and that a rule of SoMi's default lint
// configs fails a change only where the record shows it rarely fires on known-good projects.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './helpers.mjs';
import { CPP_PLANT, CS_PLANT, HAS_SDK, JS_PLANT, NEEDS_CLANG_TIDY, PY_PLANT, lintFindings, lintRepo } from './lint-harness.mjs';
import { clangTidyEnv } from './lint-shipped.mjs';

const NAMES = ['eslint', 'ruff', 'clang-tidy', 'roslynator'];
const read = (...parts) => fs.readFileSync(path.join(REPO, ...parts), 'utf8');

test('the guides, the architecture and the changelog cover C++, the linters and effort', () => {
  const unreleased = /\n## \[Unreleased\][^\n]*\n([\s\S]*?)(?=\n## \[)/.exec(read('CHANGELOG.md'))?.[1] ?? '';
  const rows = [
    ['docs/configuration.md', read('docs', 'configuration.md'), [/C\+\+/, /quality\.lint/, /"?enabled"?/, /project_config/, /"effort"/, /xhigh/, /minimal/]],
    ['docs/ARCHITECTURE.md', read('docs', 'ARCHITECTURE.md'), [/C\+\+/, /lint-failed/, /lint-unavailable/, /\beffort\b/, ...NAMES.map((n) => new RegExp(n, 'i'))]],
    ['docs/commands.md', read('docs', 'commands.md'), [/C\+\+/, /somi linters/, /linters install/, /\beffort\b/]],
    ['docs/sandbox.md', read('docs', 'sandbox.md'), [/linters install/, /project_config/, /ESLint/]],
    ['CHANGELOG.md, Unreleased', unreleased, [/C\+\+/, /\beffort\b/, /linters install/, ...NAMES.map((n) => new RegExp(n, 'i'))]],
  ];
  for (const [name, text, needs] of rows) for (const need of needs) assert.match(text, need, name);
});

test('the docs give the licence of each shipped linter', () => {
  const lines = ['configuration.md', 'ARCHITECTURE.md', 'commands.md', 'sandbox.md'].flatMap((f) => read('docs', f).split('\n'));
  for (const name of NAMES) assert.ok(lines.some((l) => l.toLowerCase().includes(name) && /\b(MIT|Apache|BSD|ISC)\b/.test(l)), `${name}: a line names its licence`);
});

/** The dated record that pins the C++ projects. */
function theRecord() {
  const dir = path.join(REPO, 'benchmarks', 'quality', 'records');
  const records = fs.readdirSync(dir).filter((f) => /\d{4}-\d{2}(-\d{2})?.*\.md$/.test(f)).map((f) => fs.readFileSync(path.join(dir, f), 'utf8'));
  const pinned = (text, project) => new RegExp(`\\b${project}@[0-9a-f]{7,40}\\b`).test(text);
  const projects = ['leveldb', 'spdlog', 'fmt', 're2', 'googletest'];
  const record = records.find((text) => projects.every((p) => pinned(text, p)));
  assert.ok(record, `one record pins ${projects.join(', ')}`);
  return record;
}

test('a dated record calibrates C++ and each linter\'s defaults, on projects at pinned commits', () => {
  const record = theRecord();
  assert.match(record, /C\+\+/);
  for (const name of NAMES) {
    const shares = record.split('\n').filter((l) => l.toLowerCase().includes(name) && /\d+(\.\d+)?\s*%/.test(l));
    assert.ok(shares.length > 0, `${name}: the share its defaults flag`);
  }
});

test('a rule that SoMi\'s default configs fail a change on is in the record, at no more than 5% on each corpus', (t) => {
  const rows = theRecord().split('\n').filter((l) => l.trim().startsWith('|'));
  const files = { 'src/plant.js': JS_PLANT.text, 'src/plant.py': PY_PLANT.text, ...(HAS_SDK ? { 'src/Plant.cs': CS_PLANT.text } : {}), ...(NEEDS_CLANG_TIDY.skip ? {} : { 'src/plant.cpp': CPP_PLANT.text }) };
  const r = lintRepo(t);
  r.write(files);
  const found = lintFindings(r.quality('commit', { env: NEEDS_CLANG_TIDY.skip ? {} : clangTidyEnv() }));
  const failing = [...new Set(found.filter((f) => f.severity === 'error').map((f) => f.rule))];
  assert.ok(failing.length > 0, 'the plants hold rules that fail');
  for (const rule of failing) {
    // The record names a rule as the gate does, in a cell of its own, with the shares it flags beside it.
    const mine = rows.filter((l) => l.split('|').some((cell) => cell.replace(/[`*\s]/g, '') === rule));
    const shares = mine.flatMap((l) => [...l.matchAll(/(\d+(?:\.\d+)?)\s*%/g)].map((m) => Number(m[1])));
    assert.ok(shares.length > 0, `${rule} has a share in the record`);
    assert.ok(shares.every((s) => s <= 5), `${rule} fails a change, and flags ${shares.join('%, ')}%`);
  }
});

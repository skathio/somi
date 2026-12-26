// The lint state where a person meets it: /somi-config shows whether linting is on, the folders whose own lint config is read, and which
// linters can run here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advise } from '../scripts/lib/advisor.mjs';
import { makeRepo } from './helpers.mjs';
import { homeEnv, tempDir } from './lint-harness.mjs';
import { canRun, entries } from './lint-shipped.mjs';

const NAMES = ['eslint', 'ruff', 'clang-tidy', 'roslynator'];

function configAnswer(t, { global = {}, project = {} } = {}) {
  const env = { ...process.env, ...homeEnv(tempDir(t)), SOMI_GLOBAL_CONFIG: '' };
  return advise({ root: makeRepo(t), env, config: { ...global, ...project }, configLayers: [global, project], host: 'claude', now: () => '2026-01-02T00:00:00Z' }, { request: 'x', hint: 'config' });
}

test('/somi-config shows whether linting is on, the trusted folders and which linters can run', (t) => {
  const lint = { enabled: false, project_config: ['/work/mine', '/work/ours'] };
  const rows = [
    ['the defaults', {}, true, []],
    ['the user\'s own config', { global: { quality: { lint } } }, false, lint.project_config],
    ['a project\'s config, which sets neither', { project: { quality: { lint } } }, true, []],
    ['values that are ignored', { global: { quality: { lint: { enabled: 'no', project_config: ['mine'] } } } }, true, []],
  ];
  for (const [name, layers, enabled, folders] of rows) {
    const shown = configAnswer(t, layers).lint;
    assert.equal(shown?.enabled, enabled, name);
    assert.deepEqual(shown.project_config, folders, name);
    for (const linter of NAMES) assert.equal(entries(shown, linter).length, 1, `${name}: ${linter} is shown`);
    assert.deepEqual(['eslint', 'ruff', 'clang-tidy'].map((linter) => canRun(shown, linter)), [true, true, false], `${name}: clang-tidy is not installed in this home`);
  }
  const { advice, quality_ignored: ignored } = configAnswer(t, { project: { quality: { lint } } });
  assert.ok(ignored.some((i) => i.where === 'project' && i.key.startsWith('quality.lint')), 'what a project set is shown as ignored');
  assert.match(advice, /quality\.lint/);
});

// The effort of a tier where a person meets it: /somi-config shows it beside the model, and the hook that asks before SoMi's config is
// changed asks for effort and for lint too. How a tier is read and passed on is in tests/tier-effort.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { advise } from '../scripts/lib/advisor.mjs';
import { REPO, makeRepo } from './helpers.mjs';

function configAnswer(t, config) {
  return advise({ root: makeRepo(t), env: { ...process.env, SOMI_GLOBAL_CONFIG: '' }, config, configLayers: [config, {}], host: 'claude', now: () => '2026-01-02T00:00:00Z' }, { request: 'x', hint: 'config' });
}

test('/somi-config shows each tier\'s effort beside its model', (t) => {
  const { tiers, advice } = configAnswer(t, { tiers: { claude: { low: { effort: 'low' }, high: { model: 'my-model', effort: 'xhigh' } } } });
  assert.deepEqual(Object.entries(tiers).map(([tier, s]) => [tier, s.model, s.effort ?? null]), [['low', 'haiku', 'low'], ['medium', 'sonnet', null], ['high', 'my-model', 'xhigh']]);
  assert.match(advice, /effort/);
});

test('changing lint or effort in SoMi\'s config through a file tool asks first, as a tier or a limit does', (t) => {
  const dir = makeRepo(t);
  const ask = (tool_name, tool_input) => {
    const r = spawnSync(process.execPath, [path.join(REPO, 'hooks', 'pre-tool', 'guard-tier-config.mjs')], {
      input: JSON.stringify({ tool_name, tool_input }), encoding: 'utf8', cwd: dir,
      env: { PATH: process.env.PATH, HOME: dir, SOMI_GLOBAL_CONFIG: '', CLAUDE_PROJECT_DIR: dir, SOMI_AUDIT_LOG: path.join(dir, '.git', 'audit.log') },
    });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecision : null;
  };
  const [project, user] = [`${dir}/.somi/config.json`, `${dir}/.config/somi/config.json`];
  const edit = (file_path, old_string, new_string) => ['Edit', { file_path, old_string, new_string }];
  const rows = [
    ['an edit that names lint', edit(user, '"lint": {}', '"lint": { "enabled": false }'), 'ask'],
    ['an edit that takes lint out', edit(user, '"lint": { "enabled": true }', ''), 'ask'],
    ['an edit that names effort', edit(user, '"effort": "high"', '"effort": "low"'), 'ask'],
    ['the project\'s file', edit(project, '"effort": "high"', '"effort": "low"'), 'ask'],
    ['a write of the whole file', ['Write', { file_path: user, content: '{"lint":{"project_config":["/"]}}' }], 'ask'],
    ['an edit that trusts a folder and does not name lint', edit(user, '"project_config": []', '"project_config": ["/work/theirs"]'), 'ask'],
    ['an edit that turns linting off and does not name it', edit(user, '"enabled": true', '"enabled": false'), 'ask'],
    ['an edit of a limit alone', edit(user, '"cognitive": 15', '"cognitive": 40'), 'ask'],
    ['several edits', ['MultiEdit', { file_path: user, edits: [{ old_string: 'true', new_string: 'false' }] }], 'ask'],
    ['a patch, as Copilot sends it', ['Edit', `*** Begin Patch\n*** Update File: ${user}\n@@\n-  "enabled": true\n+  "enabled": false\n*** End Patch`], 'ask'],
    ['an edit that names another setting may still reach into one of these', edit(user, 'true } }, "signals": {}', 'false } }, "signals": {}'), 'ask'],
    ['a write of the whole file with another setting alone', ['Write', { file_path: user, content: '{"signals":{"paths":[]}}' }], null],
    ['another file', edit(`${dir}/src/config.json`, '"lint": 1', '"effort": 2'), null],
  ];
  for (const [name, [tool, input], decision] of rows) assert.equal(ask(tool, input), decision, name);
});

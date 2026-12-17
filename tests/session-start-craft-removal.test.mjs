// Code-craft is loaded on demand through routing, not at session start; the rules digest and its session-start hook stay as they are.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, makeRepo } from './helpers.mjs';
import { advise } from '../scripts/lib/advisor.mjs';
import { libraryPath, WORKFLOWS } from '../scripts/lib/workflows.mjs';

const CRAFT_HOOK_NAME = 'inject-craft.mjs';
const DIGEST_COMMAND = 'node "${CLAUDE_PLUGIN_ROOT}/hooks/session-start/inject-digest.mjs"';
// The digest and its hook are kept byte for byte, so each is pinned by the SHA-256 of the 5.9.0 file.
const UNCHANGED_FILE_HASHES = Object.freeze({
  'rules/digest.md': 'af9fee1b24b275172ea356156a5220e24d137c3bbf323d917449e0b8756d0959',
  'hooks/session-start/inject-digest.mjs': 'b5630a1e089c46e1eee1a943d5619be5d3e176feec6af21ddf8ee713bb1bf295',
});
const CRAFT_ROUTES = ['build', 'debug', 'refactor', 'review'];
const ADVISED_CRAFT_ROUTES = ['build', 'debug', 'refactor'];

// Every host's hook file: each JSON file in hooks/, and each plugin or extension manifest that could carry hooks.
const hostHookFiles = () => [
  ...fs.readdirSync(path.join(REPO, 'hooks')).filter((f) => f.endsWith('.json')).map((f) => path.join('hooks', f)),
  '.claude-plugin/plugin.json',
  '.copilot-extension/extension.json',
].filter((rel) => fs.existsSync(path.join(REPO, rel)));

const sessionStartCommands = (rel) => {
  const groups = JSON.parse(fs.readFileSync(path.join(REPO, rel), 'utf8')).hooks?.SessionStart ?? [];
  return groups.flatMap((g) => (g.hooks ?? []).map((h) => h.command));
};

test('no host hook file registers the code-craft session-start hook', () => {
  const files = hostHookFiles();
  assert.ok(files.includes(path.join('hooks', 'hooks.json')), 'the Claude Code and Copilot CLI hook file is checked');
  for (const rel of files) {
    assert.doesNotMatch(fs.readFileSync(path.join(REPO, rel), 'utf8'), new RegExp(CRAFT_HOOK_NAME.replace('.', '\\.')), rel);
  }
});

test('the code-craft session-start hook file is gone', () => {
  assert.equal(fs.existsSync(path.join(REPO, 'hooks', 'session-start', CRAFT_HOOK_NAME)), false);
});

test('the digest session-start hook is still registered in the hook file, with the same command', () => {
  const commands = sessionStartCommands(path.join('hooks', 'hooks.json'));
  assert.ok(commands.includes(DIGEST_COMMAND), JSON.stringify(commands));
});

test('the rules digest and its session-start hook are byte for byte unchanged', () => {
  for (const [rel, want] of Object.entries(UNCHANGED_FILE_HASHES)) {
    const got = crypto.createHash('sha256').update(fs.readFileSync(path.join(REPO, rel))).digest('hex');
    assert.equal(got, want, rel);
  }
});

test('code-craft stays among the skills of the build, debug, refactor and review routes', () => {
  for (const route of CRAFT_ROUTES) assert.ok(WORKFLOWS[route].skills.includes('code-craft'), route);
});

test('somi_route names code-craft in the skills it returns for build, debug and refactor work', (t) => {
  const ctx = { root: makeRepo(t), env: { ...process.env, SOMI_GLOBAL_CONFIG: '' }, config: {}, configLayers: [{}], host: 'claude', now: () => '2026-01-02T00:00:00Z' };
  const craft = libraryPath('skills', 'code-craft');
  assert.ok(fs.existsSync(craft), 'the skill file itself stays');
  for (const route of ADVISED_CRAFT_ROUTES) {
    const r = advise(ctx, { request: 'Change how the parser reads numbers', hint: route });
    assert.equal(r.route, route);
    assert.ok((r.skills ?? []).includes(craft), route);
  }
});

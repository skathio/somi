// A clone whose depth reaches exactly to the first commit: git lists that root in its shallow file, yet the root has no parents, so the
// walk ends at a real root and the window is whole.
// The guides that describe the history window: hosts, configuration and architecture each say that full history is not required, give
// the 1,001-commit window from the merge base and a bounded fetch for it, and document somi_quality's coverage field with every reason a
// skipped check can carry. The changelog's 5.9.0 release has an entry for it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs, { readFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { qualityGate } from '../scripts/lib/quality/gate.mjs';
import { limitsFor } from '../scripts/lib/quality/limits.mjs';
import { listFiles, snapshotTree } from '../scripts/lib/git-tree.mjs';
import { writeFiles } from './helpers.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(join(root, file), 'utf8');
const GUIDES = ['docs/hosts.md', 'docs/configuration.md', 'docs/ARCHITECTURE.md'];
const REASONS = ['shallow', 'partial', 'no-history', 'unreadable', 'coverage-report'];

const GIT_ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, env: GIT_ENV, encoding: 'utf8' }).trim();
const data = (text) => `data ${Buffer.byteLength(text)}\n${text}\n`;
const jsValue = (i) => `export const v = ${i};\n`;

function tempDir(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(join(os.tmpdir(), 'somi-window-root-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// 20 commits, oldest first: a first commit, src/a.js with src/b.js eight times, then filler.
function shortRepo(t) {
  const commits = [{ 'src/a.js': jsValue(0), 'src/b.js': jsValue(0), 'src/c.js': jsValue(0) }];
  for (let i = 1; i <= 8; i += 1) commits.push({ 'src/a.js': jsValue(i), 'src/b.js': jsValue(i) });
  for (let i = 1; i <= 11; i += 1) commits.push({ 'src/c.js': jsValue(i) });
  const stream = commits.map((files, i) => `commit refs/heads/main\ncommitter f <f@example.invalid> ${1767225600 + i} +0000\n${data(`c${i}`)}`
    + Object.entries(files).map(([f, text]) => `M 100644 inline ${f}\n${data(text)}`).join('')).join('');
  const dir = tempDir(t);
  git(dir, 'init', '-q', '-b', 'main');
  execFileSync('git', ['fast-import', '--quiet'], { cwd: dir, env: GIT_ENV, input: stream });
  git(dir, 'reset', '-q', '--hard', 'main');
  return { dir, count: commits.length };
}

function cloneOf(t, origin, ...options) {
  const clone = join(tempDir(t), 'repo');
  execFileSync('git', ['clone', '-q', ...options, `file://${origin}`, clone], { env: GIT_ENV, stdio: 'ignore' });
  return clone;
}

async function gateOn(dir) {
  writeFiles(dir, { 'src/a.js': jsValue(99) });
  const tree = snapshotTree(dir);
  return qualityGate(dir, { from: git(dir, 'rev-parse', 'HEAD'), to: tree, limits: limitsFor('pr'), mode: 'project', scope: 'pr', now: '2031-01-01T00:00:00Z', repoFiles: listFiles(dir, tree), forbid: [] });
}

const historyOf = (r) => [...r.violations, ...r.warnings].filter((f) => ['hotspot', 'co-change'].includes(f.rule) || f.rule === 'check-skipped');

test('a clone whose depth reaches exactly to the first commit runs both checks, though git lists that root as shallow', async (t) => {
  const { dir: origin, count } = shortRepo(t);
  const full = await gateOn(cloneOf(t, origin));
  assert.ok(historyOf(full).some((f) => f.rule === 'co-change'), 'the full clone gives the finding');
  const clone = cloneOf(t, origin, '--depth', String(count));
  assert.equal(git(clone, 'rev-parse', '--is-shallow-repository'), 'true', 'the setup: the root is listed as a boundary');
  assert.deepEqual(historyOf(await gateOn(clone)), historyOf(full));
  const cut = cloneOf(t, origin, '--depth', String(count - 1));
  assert.deepEqual(historyOf(await gateOn(cut)).map((w) => [w.name, w.reason]).sort(), [['co-change', 'shallow'], ['hotspot', 'shallow']], 'one commit short is still cut');
});

for (const file of GUIDES) {
  test(`${file} says full history is not required, gives the window and a bounded fetch, and documents coverage and its reasons`, () => {
    const text = read(file);
    assert.match(text, /full history is not required/i);
    assert.match(text, /1,001 commits/);
    assert.match(text, /merge base/);
    assert.match(text, /git fetch [^`\n]*--deepen=1001/, 'a bounded fetch recipe');
    assert.match(text, /coverage: \{ complete, skipped/, 'the coverage field');
    for (const reason of REASONS) assert.ok(text.includes(`\`${reason}\``), `${file}: reason ${reason}`);
  });
}

test('the changelog\'s 5.9.0 release has an entry for the history window and coverage', () => {
  const release = read('CHANGELOG.md').split('## [5.9.0]')[1].split('\n## [')[0];
  assert.match(release, /hotspot/);
  assert.match(release, /coverage: \{ complete, skipped/);
});

// A `git` first on PATH that runs the real one, with `edit` (a shell snippet) applied first; the test restores PATH after.
function gitShim(t, edit) {
  const real = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  const bin = tempDir(t);
  fs.writeFileSync(join(bin, 'git'), `#!/bin/sh\n${edit}\nexec "${real}" "$@"\n`, { mode: 0o755 });
  const before = process.env.PATH;
  process.env.PATH = `${bin}:${before}`;
  t.after(() => { process.env.PATH = before; });
}

// git before 2.31 has no --path-format: rev-parse echoes the flag it does not know and prints the path relative to the work tree.
const GIT_230 = `case " $* " in *" --path-format=absolute "*)
  echo "--path-format=absolute"
  set -- $(for a in "$@"; do [ "$a" = "--path-format=absolute" ] || printf '%s\\n' "$a"; done) ;;
esac`;

test('on git older than 2.31 a depth-1 clone still finds its shallow boundary and skips with reason shallow', async (t) => {
  const { dir: origin } = shortRepo(t);
  const clone = cloneOf(t, origin, '--depth', '1');
  gitShim(t, GIT_230);
  assert.deepEqual(historyOf(await gateOn(clone)).map((w) => [w.name, w.reason]).sort(), [['co-change', 'shallow'], ['hotspot', 'shallow']]);
});

test('a shallow-file path git gives as more than one line is unreadable history, never a whole window', async (t) => {
  const { dir: origin } = shortRepo(t);
  const clone = cloneOf(t, origin, '--depth', '1');
  gitShim(t, 'case " $* " in *" --git-path shallow "*) echo "extra";; esac');
  assert.deepEqual(historyOf(await gateOn(clone)).map((w) => [w.name, w.reason]).sort(), [['co-change', 'unreadable'], ['hotspot', 'unreadable']]);
});

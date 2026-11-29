// hashira v3.5.0's kit check reads absolute references under the repo's Pages path (kit-refs with --repo), in
// pages-site as in pages-build. A workflow comment that still says it reads relative ones only would tell a
// maintainer the release's strict check is the one thing between a missing kit file and a deploy, which it is not.
//
// What the adoption left as it was is pinned here too: the release still checks the uploaded tar with check-dist's
// strict mode, the page is still served under the repository's own name (the one path hashira's kit check reads, so
// a rename that the page's base does not follow would pass with a kit file missing), and the release build is kept
// seven days (hashira's artifact_retention_days), as docs/VERSIONING.md tells the maintainer who approves it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './helpers.mjs';

const WORKFLOWS = '.github/workflows';
const read = (rel) => fs.readFileSync(path.join(REPO, rel), 'utf8');
const code = (file) => read(path.join(WORKFLOWS, file)).split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
// One job of a workflow, comments dropped: from its two-space-indented key to the next one.
const job = (file, name) => new RegExp(`^ {2}${name}:[ \\t]*\\n((?: {4,}.*\\n|[ \\t]*\\n)*)`, 'm').exec(code(file))?.[1] ?? '';
const files = fs.readdirSync(path.join(REPO, WORKFLOWS)).filter((f) => /\.ya?ml$/.test(f));
// A file's comment lines, joined into one line of prose.
const said = (file) => fs.readFileSync(path.join(REPO, WORKFLOWS, file), 'utf8').split('\n').filter((l) => /^\s*#/.test(l)).map((l) => l.replace(/^\s*#\s?/, '')).join(' ');

test('the workflows are read: an empty list would pass every test below', () => {
  assert.ok(files.includes('publish.yml') && files.includes('site-check.yml'), files.join(', '));
});

test("no workflow says hashira's kit check reads relative references only", () => {
  for (const file of files) assert.doesNotMatch(said(file), /relative (ones|references|refs) only/i, file);
});

test("publish.yml says what its strict check adds to pages-site's own kit check", () => {
  const text = said('publish.yml');
  assert.match(text, /pages-site checks the page's kit references, absolute \/somi\/_kit\/ ones included/);
  assert.match(text, /check-dist's strict mode/);
});

test("the release still checks the uploaded `site` artifact with check-dist's strict mode before `publish`", () => {
  const kit = job('publish.yml', 'site-kit');
  assert.match(kit, /^ {4}needs: site-build$/m);
  assert.match(kit, /^ {10}name: site$/m, 'it downloads the artifact the release deploys');
  assert.match(kit, /tar -xf "\$\{RUNNER_TEMP\}\/pages\/artifact\.tar"/, 'it reads the tar, not the build folder');
  assert.match(kit, /node site\/scripts\/check-dist\.mjs --kit /);
  assert.match(job('publish.yml', 'publish'), /^ {4}needs: \[[^\]]*\bsite-kit\b[^\]]*\]$/m);
});

test("the page is served under the repository's own name, the path hashira's kit check reads", () => {
  const name = /github\.com\/[^/]+\/([^/]+?)(?:\.git)?$/.exec(JSON.parse(read('package.json')).repository.url)?.[1];
  assert.ok(name, 'package.json names the repository');
  const base = `/${name}/`;
  assert.equal(/^\s*base:\s*'([^']*)'/m.exec(read('site/vite.config.ts'))?.[1], base, 'site/vite.config.ts base');
  assert.equal(/^const BASE = '([^']*)';$/m.exec(read('site/scripts/check-dist.mjs'))?.[1], base, 'check-dist.mjs BASE');
});

test('the release build is kept seven days, as docs/VERSIONING.md says, so a late approval still deploys it', () => {
  const build = /^  site-build:\n[\s\S]*?(?=^  \S)/m.exec(code('publish.yml'))?.[0] ?? '';
  assert.match(build, /pages-site\.yml@v3/, 'site-build calls pages-site');
  assert.match(build, /^\s+artifact_retention_days: 7$/m, 'site-build keeps its artifact 7 days');
  assert.equal((code('publish.yml').match(/artifact_retention_days/g) ?? []).length, 1, 'set once, on site-build');
  // `publish` downloads the npm tarball after the same approval, so it is kept as long.
  const version = /^  version:\n[\s\S]*?(?=^  \S)/m.exec(code('publish.yml'))?.[0] ?? '';
  assert.match(version, /name: npm-tarball\n(?:\s+.*\n)*?\s+retention-days: 7\n/, 'npm-tarball kept 7 days');
  // The prebuilt deploy uploads nothing, so pages-site ignores the input there.
  assert.doesNotMatch(code('site.yml'), /artifact_retention_days/);
  assert.match(read('docs/VERSIONING.md').replace(/\s+/g, ' '), /The build is kept seven days, so approve `publish` within seven days/);
});

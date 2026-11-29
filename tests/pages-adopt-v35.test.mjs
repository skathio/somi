// hashira v3.5.0, adopted: site-check.yml builds the page and the docs through pages-build, the build-only workflow
// whose jobs hold `contents: read` only, so a Dependabot or fork pull request, whose token is read-only, can start
// it. Its build checks absolute /somi/_kit/ references itself (kit-refs with --repo), so the check-dist --kit job
// goes. The release keeps pages-site: its build uploads the `site` artifact a later prebuilt call deploys.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './helpers.mjs';

const read = (rel) => fs.readFileSync(path.join(REPO, rel), 'utf8');
const code = (s) => s.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
const CI = '.github/workflows/ci.yml';
const CHECK = '.github/workflows/site-check.yml';
const SITE = '.github/workflows/site.yml';
const PUBLISH = '.github/workflows/publish.yml';
const PAGES_BUILD = /^skathio\/hashira\/\.github\/workflows\/pages-build\.yml@v3$/;
const PAGES_SITE = /^skathio\/hashira\/\.github\/workflows\/pages-site\.yml@v3$/;
const NPM_CI = /^skathio\/hashira\/\.github\/workflows\/npm-package-ci\.yml@v3$/;
// The inputs that build the page and the docs, the same in every build of them.
const BUILD_INPUTS = ['install_command', 'site_build_command', 'site_output', 'test_command', 'coverage_path'];

// Each job of a workflow, comments dropped: a two-space-indented key under `jobs:` starts one.
function jobsOf(rel, text = code(read(rel))) {
  const parts = text.slice(text.search(/^jobs:\s*$/m)).split(/^ {2}([A-Za-z0-9_-]+):[ \t]*$/m).slice(1);
  const out = [];
  for (let i = 0; i < parts.length; i += 2) out.push({ name: parts[i], body: parts[i + 1] });
  return out;
}

const usesOf = (body) => /^ {4}uses:\s*(\S+)/m.exec(body)?.[1] ?? '';
const unquote = (v) => v.trim().replace(/^(['"])([\s\S]*)\1$/, '$2');

// The one-line `key: value` pairs under a job's `with:`.
function withOf(body) {
  const m = /^ {4}with:[ \t]*\n((?: {6,}.*\n|[ \t]*\n)*)/m.exec(body);
  return Object.fromEntries([...(m?.[1] ?? '').matchAll(/^ {6}([A-Za-z0-9_-]+):\s*(.*)$/gm)].map(([, k, v]) => [k, unquote(v)]));
}

// The grants under a job's `permissions:`, as { scope: level }; `{}` when it grants nothing.
function grantsOf(body) {
  const m = /^ {4}permissions:[ \t]*(\{\})?[ \t]*\n((?: {6,}.*\n)*)/m.exec(body);
  if (!m) return undefined;
  return Object.fromEntries([...m[2].matchAll(/^ {6}([a-z-]+):\s*([a-z]+)/gm)].map(([, k, v]) => [k, v]));
}

// The site-check.yml jobs that call pages-build; none is a failure, so no test below passes on an empty list.
function pagesBuildJobs() {
  const found = jobsOf(CHECK).filter((j) => PAGES_BUILD.test(usesOf(j.body)));
  assert.ok(found.length >= 1, 'a site-check.yml job calls pages-build.yml@v3');
  return found;
}

test('site-check.yml builds the page and the docs through one pages-build call', () => {
  assert.equal(pagesBuildJobs().length, 1);
});

test("site-check.yml's pages-build call grants contents: read and nothing else", () => {
  for (const { name, body } of pagesBuildJobs()) assert.deepEqual(grantsOf(body), { contents: 'read' }, `site-check.yml ${name}`);
});

// GitHub checks every called workflow's grants before a run starts, a job skipped by `if:` included, so one
// pages-site call anywhere in the file could stop a read-only pull request run before any job ran.
test('site-check.yml calls no pages-site and no job in it holds more than contents: read', () => {
  for (const { name, body } of jobsOf(CHECK)) {
    assert.doesNotMatch(usesOf(body), PAGES_SITE, `site-check.yml ${name} calls pages-site`);
    for (const [scope, level] of Object.entries(grantsOf(body) ?? {})) {
      assert.ok(scope === 'contents' && level === 'read', `site-check.yml ${name} grants ${scope}: ${level}`);
    }
  }
});

test("site-check.yml's pages-build call runs on pull requests, Dependabot's included", () => {
  for (const { name, body } of pagesBuildJobs()) {
    const cond = /^ {4}if:\s*(.+)$/m.exec(body)?.[1] ?? '';
    assert.doesNotMatch(cond, /pull_request|event_name|dependabot|github\.actor/i, `site-check.yml ${name} if: ${cond}`);
  }
});

test('the pull request build passes no deploy input: pages-build never deploys', () => {
  for (const { name, body } of pagesBuildJobs()) {
    for (const key of ['deploy', 'prebuilt', 'released', 'source']) assert.ok(!(key in withOf(body)), `site-check.yml ${name} passes ${key}`);
  }
});

test('the pull request build installs, builds, tests and reports coverage as site.yml builds the page', () => {
  const site = jobsOf(SITE).find((j) => PAGES_SITE.test(usesOf(j.body)));
  assert.ok(site, 'site.yml calls pages-site');
  const want = withOf(site.body);
  for (const { name, body } of pagesBuildJobs()) {
    const got = withOf(body);
    for (const key of BUILD_INPUTS) assert.equal(got[key], want[key], `site-check.yml ${name} ${key}`);
    assert.notEqual(got.docs, 'false', `site-check.yml ${name} builds the docs`);
  }
});

test("site-check.yml's hashira pin keeps the rolling major tag comment", () => {
  const pins = read(CHECK).split('\n').filter((l) => /^\s*uses:\s*skathio\/hashira\//.test(l));
  assert.ok(pins.length >= 1, 'a hashira pin');
  for (const line of pins) assert.match(line, /@v3\s+#\s*rolling major tag\b/, line.trim());
});

test('site-check.yml keeps the deny-all baseline', () => {
  assert.match(code(read(CHECK)), /^permissions:\s*\{\}\s*$/m);
});

// pages-build's kit-refs check reads absolute /somi/_kit/ references, which is all check-dist --kit added.
test('site-check.yml runs no check-dist --kit job of its own', () => {
  for (const { name, body } of jobsOf(CHECK)) {
    assert.doesNotMatch(body, /check-dist\.mjs\b[^\n]*--kit/, `site-check.yml ${name}`);
    assert.doesNotMatch(body, /uses:\s*actions\/download-artifact@/, `site-check.yml ${name} downloads the Pages artifact`);
  }
});

test('ci.yml still calls no Pages workflow, pages-build included', () => {
  for (const { name, body } of jobsOf(CI)) {
    assert.doesNotMatch(usesOf(body), /hashira\/\.github\/workflows\/pages-(site|build)\.yml|\.\/\.github\/workflows\/site(-check)?\.yml/, `ci.yml ${name}`);
  }
});

test('the release and a page-only deploy keep pages-site, building the `site` artifact the prebuilt deploy takes', () => {
  const build = jobsOf(PUBLISH).find((j) => j.name === 'site-build');
  assert.ok(build && PAGES_SITE.test(usesOf(build.body)), 'publish.yml site-build calls pages-site');
  assert.equal(withOf(build.body).deploy, 'false');
  assert.equal(withOf(build.body).artifact_name, 'site');
  const site = jobsOf(SITE).filter((j) => PAGES_SITE.test(usesOf(j.body)));
  assert.equal(site.length, 1, 'site.yml calls pages-site');
  assert.equal(withOf(site[0].body).artifact_name, 'site');
});

// The Pages calls with coverage_path in workflows that also run npm-package-ci, as { where, given }.
function coveredPagesBesideNpmCi() {
  const files = fs.readdirSync(path.join(REPO, '.github/workflows')).filter((f) => /\.ya?ml$/.test(f));
  return files.flatMap((file) => {
    const all = jobsOf(`.github/workflows/${file}`);
    if (!all.some((j) => NPM_CI.test(usesOf(j.body)))) return [];
    return all
      .filter((j) => PAGES_SITE.test(usesOf(j.body)) || PAGES_BUILD.test(usesOf(j.body)))
      .map((j) => ({ where: `${file} ${j.name}`, given: withOf(j.body) }))
      .filter(({ given }) => given.coverage_path);
  });
}

// npm-package-ci uploads its coverage as `coverage`; two artifacts of one run cannot share a name.
test('a workflow that runs npm-package-ci beside a Pages build with coverage_path names the Pages coverage artifact', () => {
  for (const { where, given } of coveredPagesBesideNpmCi()) {
    const artifact = given.coverage_artifact_name ?? '';
    assert.ok(artifact !== '' && artifact !== 'coverage', `${where}: coverage_artifact_name '${artifact}'`);
    assert.notEqual(artifact, given.artifact_name ?? 'github-pages', `${where}: same name as the Pages artifact`);
  }
});

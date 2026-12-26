// The 5.5.0 release: the code-craft skill and the routes it is attached to, the docs that list every new gate check, and the version,
// changelog and roadmap that docs/VERSIONING.md asks a release to carry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, makeRepo } from './helpers.mjs';
import { advise } from '../scripts/lib/advisor.mjs';
import { WORKFLOWS, libraryPath } from '../scripts/lib/workflows.mjs';
import { report } from '../scripts/lib/quality/findings.mjs';
import { auditMoved, auditRemoved } from './audit-record.mjs';

const read = (rel) => fs.readFileSync(path.join(REPO, rel), 'utf8');
const json = (rel) => JSON.parse(read(rel));
const SKILL = 'library/skills/code-craft.md';
const VERSION = '5.5.0';

// The report IDs whose final status in the research's three verification files is verified or corrected. Every ID they hold is one of
// these ranges, except CH13-6, the one entry left unverified. Follow-ups (F-xx) and dropped items carry no such status.
const RANGES = { C: 5, E: 2, F: 4, G: 36, J: 3, N: 7, T: 9, 'SRP-': 8, 'OCP-': 13, 'LSP-': 17, 'ISP-': 8, 'DIP-': 11, 'CH1-': 1, 'CH2-': 17, 'CH3-': 24, 'CH4-': 29, 'CH5-': 13, 'CH6-': 8, 'CH7-': 8, 'CH8-': 5, 'CH9-': 13, 'CH10-': 8, 'CH11-': 10, 'CH12-': 5, 'CH13-': 18 };
const pad = (n) => String(n).padStart(2, '0');
const range = (prefix, last, form = String) => Array.from({ length: last }, (_, i) => `${prefix}${form(i + 1)}`);
const CHECKED = new Set([...Object.entries(RANGES).flatMap(([p, n]) => range(p, n)), ...range('G-', 34, pad), ...range('I-', 41, pad)]);
CHECKED.delete('CH13-6');

// Anything shaped like a report ID: SOLID entries, Clean Code codes and chapter entries, gate items, follow-ups and dropped items.
const ID = /(?<![A-Za-z0-9-])(?:(?:SRP|OCP|LSP|ISP|DIP)-\d+|CH\d+-\d+|[GIFD]-\d{2}|[CEFGJNT]\d+)(?![A-Za-z0-9]|-\d)/g;
const idsIn = (text) => text.match(ID) ?? [];
const skillText = () => read(SKILL);
const ruleLines = () => skillText().split('\n').filter((l) => /^\s*(?:[-*+]|\d+\.)\s+\S/.test(l));

// The lead ID of each digest and lens line ranked in report section 6.3, with CH13-11 in place of CH13-12.
const RANKED = ['CH7-2', 'CH13-11', 'CH9-10', 'CH8-3', 'T6', 'T7', 'CH13-10', 'CH13-3', 'ISP-3', 'C2', 'CH13-8', 'CH9-8', 'F2', 'G2', 'G31', 'G34', 'G35', 'J3', 'N7', 'C1', 'CH4-11', 'LSP-1'];
// Ranked lines left out of the skill. With the skill loaded in every session, the full set cost strict successes on the benchmark:
// rules that push toward less code went with more copied code, and rules open to reading gave nothing a reviewer could check. Without
// these lines the skill kept its gain on a rule-by-rule review and lost no strict success.
const LEFT_OUT = ['OCP-8', 'CH12-5', 'CH6-2', 'G27', 'SRP-7', 'G22', 'CH11-1', 'CH8-1', 'N1'];

test('code-craft.md exists in the library and has fewer than 100 lines', () => {
  assert.ok(fs.existsSync(path.join(REPO, SKILL)), SKILL);
  assert.ok(fs.existsSync(libraryPath('skills', 'code-craft')));
  const lines = skillText().split('\n').length;
  assert.ok(lines < 100, `${lines} lines`);
});

test('every rule in code-craft.md cites at least one report ID', () => {
  assert.ok(ruleLines().length > 0, 'the skill lists rules');
  for (const line of ruleLines()) assert.ok(idsIn(line).length > 0, `no report ID: ${line}`);
});

test('every ID code-craft.md cites has the final status verified or corrected', () => {
  const cited = idsIn(skillText());
  assert.ok(cited.length > 0);
  for (const id of cited) assert.ok(CHECKED.has(id), `${id} is not verified or corrected`);
});

test('code-craft.md holds every line ranked in section 6.3 except those left out, with CH13-11 in place of CH13-12 and CH9-10 reworded', () => {
  const cited = new Set(idsIn(skillText()));
  for (const id of RANKED) assert.ok(cited.has(id), `${id} is not cited`);
  for (const id of LEFT_OUT) assert.equal(cited.has(id), false, `${id} was left out`);
  assert.equal(cited.has('CH13-12'), false, 'CH13-11 stands in place of CH13-12');
  for (const line of ruleLines().filter((l) => idsIn(l).includes('CH9-10'))) assert.doesNotMatch(line, /any order/i, 'no source says "in any order"');
});

test('code-craft.md, a shared skill file, names no tools and no models', () => {
  assert.doesNotMatch(skillText(), /^(tools|disallowedTools|model):/m);
  assert.doesNotMatch(skillText(), /\b(opus|sonnet|haiku|fable|gemini|gpt-?\d|claude-[a-z0-9-]+)\b/i);
});

const ROUTES = ['build', 'refactor', 'debug', 'review'];
const ctxFor = (dir) => ({ root: dir, env: { ...process.env, SOMI_GLOBAL_CONFIG: '' }, config: {}, configLayers: [{}], host: 'claude', now: () => '2026-01-02T00:00:00Z' });

test('code-craft is attached to the build, refactor, debug and review routes', () => {
  for (const route of ROUTES) assert.ok(WORKFLOWS[route].skills.includes('code-craft'), route);
});

// A review request is answered through somi_review, so somi_route lists skills only for the code routes.
test('somi_route lists code-craft among the skills of a build, refactor and debug request', (t) => {
  const ctx = ctxFor(makeRepo(t));
  const want = libraryPath('skills', 'code-craft');
  const build = advise(ctx, { request: 'Add a helper that doubles a number' });
  assert.equal(build.route, 'build');
  assert.ok((build.skills ?? []).includes(want), 'build');
  for (const route of ['refactor', 'debug']) {
    const r = advise(ctx, { request: `Do the ${route} work on the parser`, hint: route });
    assert.equal(r.route, route);
    assert.ok((r.skills ?? []).includes(want), route);
  }
});

// The new checks are the ones the 5.5.0 calibration record measures, one row per check and corpus.
const RECORD = 'benchmarks/quality/records/calibration-2026-12.md';
function newChecks() {
  const checks = new Map();
  for (const m of read(RECORD).matchAll(/^\| `([a-z0-9-]+)` \| ([^|]+?) \|/gm)) checks.set(m[1], new Set([...(checks.get(m[1]) ?? []), m[2]]));
  return checks;
}
const advises = (rule) => {
  const ctx = { warnings: [], violations: [], mode: 'gate' };
  report(ctx, { rule, file: 'a.js', line: 1, value: 1, limit: 0 });
  return ctx.warnings.length === 1;
};
const LANGUAGE = { 'JavaScript/TypeScript': /JavaScript|TypeScript|\bJS\b|\bTS\b/, Python: /Python/, 'C#': /C#/ };
const EVERY = /\b(every|all|any) (supported |covered )?languages?\b/i;
const languagesOf = (rule, corpora) => (rule.startsWith('css-') ? [/CSS|stylesheet/i] : [...corpora].map((c) => LANGUAGE[c]));

// A line that names the check, with the headings it sits under: where a doc says which languages a check covers and whether it fails.
function contexts(text, rule) {
  const named = new RegExp(`(?<![a-z0-9-])${rule}(?![a-z0-9-])`);
  const headings = [];
  const found = [];
  for (const line of text.split('\n')) {
    const h = /^(#+)\s/.exec(line);
    if (h) headings.splice(h[1].length - 1, Infinity, line);
    else if (named.test(line)) found.push([...headings, line].join('\n'));
  }
  return found;
}
const listed = (context, rule, corpora) => {
  const status = advises(rule) ? /\badvi[cs]e|\badvisory/i : /\bfail/i;
  const languages = EVERY.test(context) || languagesOf(rule, corpora).every((re) => re.test(context));
  return status.test(context) && languages;
};

test('the calibration record names the new checks the docs must list', () => {
  assert.ok(newChecks().size > 0);
  for (const name of ['degenerate-override', 'export-growth', 'contract-changed']) assert.ok(newChecks().has(name), name);
});

// The rule audit of 2026-12-17 removed some of the new checks, which the docs no longer list, and moved others, whose place the audit
// record gives.
for (const doc of ['docs/configuration.md', 'docs/ARCHITECTURE.md']) {
  test(`${doc} lists every new check still run, its languages and whether it fails or advises`, () => {
    const text = read(doc);
    for (const [rule, corpora] of [...newChecks()].filter(([rule]) => !auditRemoved(rule))) {
      const found = contexts(text, rule);
      assert.ok(found.length > 0, `${rule} is not in ${doc}`);
      if (auditMoved(rule)) continue;
      assert.ok(found.some((c) => listed(c, rule, corpora)), `${doc} does not give ${rule}'s languages and whether it ${advises(rule) ? 'advises' : 'fails'}`);
    }
  });
}

test('every version file says the release VERSION names, 5.5.0 or later', () => {
  const current = read('VERSION').trim();
  const [major, minor] = (/^(\d+)\.(\d+)\.\d+(?:-beta\.[1-9]\d*)?$/.exec(current) ?? []).slice(1).map(Number);
  assert.ok(major > 5 || (major === 5 && minor >= 5), `VERSION is a release from 5.5.0 on, got ${current}`);
  for (const f of ['package.json', '.claude-plugin/plugin.json', '.copilot-extension/extension.json']) assert.equal(json(f).version, current, f);
  assert.equal(json('package-lock.json').version, current);
  assert.equal(json('package-lock.json').packages[''].version, current);
  for (const p of json('.claude-plugin/marketplace.json').plugins) assert.equal(p.version, current, 'plugin marketplace');
  for (const p of json('.copilot-extension/marketplace.json').extensions) assert.equal(p.version, current, 'extension marketplace');
});

test('CHANGELOG.md has a dated 5.5.0 entry', () => {
  const m = /^## \[5\.5\.0\] — (\d{4})-(\d{2})-(\d{2})/m.exec(read('CHANGELOG.md'));
  assert.ok(m, 'no dated ## [5.5.0] heading');
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  assert.equal(date.toISOString().slice(0, 10), `${m[1]}-${m[2]}-${m[3]}`, 'a real date');
});

test('site/src/content/roadmap.json has the 5.5.0 release', () => {
  const covered = json('site/src/content/roadmap.json').eras.flatMap((e) => e.entries.flatMap((x) => x.covers));
  assert.equal(covered.filter((v) => v === VERSION).length, 1);
});

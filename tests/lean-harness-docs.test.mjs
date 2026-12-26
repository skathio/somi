// The user guides and the changelog describe the lean harness: /somi-deliver runs plan,
// build, check, review, at most one fix and a final check; the security reviewer runs on
// medium unless something raises it; the code-craft session-start hook, the routes
// discover, atlas and incident, and `somi rules` are gone. The changelog's 6.0.0
// entry lists each removal and the new default tier as breaking, and every version file carries
// 6.0.0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const readRepoFile = (path) => readFileSync(join(repoRoot, path), 'utf8');

const GUIDES_THE_WORK_CHANGES = [
  'docs/workflows.md', 'docs/ARCHITECTURE.md', 'docs/configuration.md',
  'docs/commands.md', 'docs/hosts.md', 'README.md',
];

const REMOVED_DELIVER_STAGES = [
  'scout', 'check the handoff', 'keep', 'compare', 'audit', 'judge', 'repair', 'trace',
  'close open lines', 'enumerate', 'harden', 'check decisions', 'check safe verdicts',
  'apply defences', 'check repro', 'architecture lens',
];
const REMOVED_ROUTES = ['discover', 'atlas', 'incident'];
const REMOVED_CLI_SUBCOMMAND = 'somi rules';
const REMOVED_SESSION_HOOK = 'inject-craft.mjs';

// Wording that only a description of the removed stages uses.
const STALE_DELIVER_WORDING = [
  /\bscout/i, /\btrace\b/i, /\bharden\b/i, /\benumerate\b/i, /architecture lens/i,
  /close open lines/i, /close-open build/i, /check safe verdicts/i, /apply defences/i,
  /check repro/i, /check decisions/i, /check the handoff/i, /rules stage/i, /rule file/i,
  /`somi rules/i, /rules --audit/i,
];

// The 6.0.0 entry, which carries the lean harness.
function unreleasedEntry() {
  const changelog = readRepoFile('CHANGELOG.md');
  const start = changelog.search(/^## \[6\.0\.0\]/m);
  assert.ok(start >= 0, 'CHANGELOG.md has a [6.0.0] heading');
  const rest = changelog.slice(start).replace(/^## [^\n]*\n/, '');
  const end = rest.indexOf('\n## [');
  return end < 0 ? rest : rest.slice(0, end);
}

// The text of a guide from a marker up to the pattern that ends its section, paragraph or line.
function guideSection(guide, marker, endPattern) {
  const md = readRepoFile(guide);
  const start = md.indexOf(marker);
  assert.ok(start >= 0, `${guide} still has ${marker}`);
  const rest = md.slice(start + marker.length);
  const end = rest.search(endPattern);
  return end < 0 ? rest : rest.slice(0, end);
}

const NEXT_HEADING = /\n## /;
const NEXT_PARAGRAPH = /\n\n/;
const NEXT_DIAGRAM_LINE = /\n {2}-> /;

const DELIVER_DESCRIPTIONS = [
  { guide: 'docs/workflows.md', marker: '## Running work in stages with /somi-deliver', end: NEXT_HEADING },
  { guide: 'docs/commands.md', marker: '## /somi-deliver', end: NEXT_HEADING },
  { guide: 'docs/ARCHITECTURE.md', marker: '`workflows/deliver-stages.js`', end: NEXT_PARAGRAPH },
  { guide: 'README.md', marker: '-> /somi-deliver', end: NEXT_DIAGRAM_LINE },
];

const describedDeliver = ({ guide, marker, end }) => guideSection(guide, marker, end);

test('the 6.0.0 entry names each removed stage, route, CLI subcommand and hook', () => {
  const entry = unreleasedEntry().toLowerCase();
  const named = [...REMOVED_DELIVER_STAGES, ...REMOVED_ROUTES, REMOVED_CLI_SUBCOMMAND, REMOVED_SESSION_HOOK];
  const missing = named.filter((name) => !entry.includes(name.toLowerCase()));
  assert.deepEqual(missing, []);
});

test('the 6.0.0 entry gives the new default security-review tier, medium, as breaking', () => {
  const entry = unreleasedEntry();
  assert.match(entry, /security/i);
  assert.match(entry, /\bmedium\b/i);
  assert.match(entry, /breaking/i);
});

test('6.0.0 is prepared as one release: the changelog dates it below [Unreleased], and package.json carries it', () => {
  const changelog = readRepoFile('CHANGELOG.md');
  assert.match(changelog, /^## \[Unreleased\][ \t]*\n(?:(?!## ).*\n)*## \[6\.0\.0\] — \d{4}-\d{2}-\d{2}/m);
  assert.equal(JSON.parse(readRepoFile('package.json')).version, '6.0.0');
});

test('the 6.0.0 entry carries no local planning ids and no pointers into the state folder', () => {
  const entry = unreleasedEntry();
  assert.doesNotMatch(entry, /\.somi\/state/);
  assert.doesNotMatch(entry, /\b(requirement|milestone) \d+\b/i);
});

test('no guide the work changes still names the removed code-craft hook or the `somi rules` subcommand', () => {
  const stale = GUIDES_THE_WORK_CHANGES.filter((guide) => {
    const md = readRepoFile(guide);
    return md.includes('inject-craft') || md.includes(REMOVED_CLI_SUBCOMMAND);
  });
  assert.deepEqual(stale, []);
});

test('each description of /somi-deliver describes the lean workflow, with no removed stage', () => {
  const found = [];
  for (const description of DELIVER_DESCRIPTIONS) {
    const text = describedDeliver(description);
    for (const wording of STALE_DELIVER_WORDING) {
      if (wording.test(text)) found.push(`${description.guide}: ${wording}`);
    }
  }
  assert.deepEqual(found, []);
});

test('the /somi-deliver section of workflows.md names each step: plan, build, check, review, fix and final check', () => {
  const text = describedDeliver(DELIVER_DESCRIPTIONS[0]).toLowerCase();
  const missing = ['plan', 'build', 'check', 'review', 'fix', 'final check'].filter((step) => !text.includes(step));
  assert.deepEqual(missing, []);
});

test("configuration.md's security reviewer section gives medium as the default and each way it runs on high", () => {
  const text = guideSection('docs/configuration.md', "## The security reviewer's tier", NEXT_HEADING);
  for (const needed of [/\bmedium\b/i, /\bhigh\b/i, /security_tier/, /sensitive/, /asked|ask for|asks for/i]) {
    assert.match(text, needed);
  }
});

#!/usr/bin/env node
// Measures the checks added since 5.5.0 on one calibration project, for the records that decide which of them fail a change. Two passes:
//   --head      the whole tree at HEAD scored as one change that adds it, so every check sees all of the code. For each check, the
//               share of the files it can flag that it flags: the scored product files, the test files for a check on tests, the
//               TypeScript product files for a check on TypeScript, and the stylesheets for a stylesheet check (populations below). And
//               the share of what the check checks that it flags: its unit, such as a function, a catch clause or an override, counted
//               by check-units.mjs. The thresholds are set to their probe values, so one run also gives the value each threshold
//               reaches on every function, class or comment it measures.
//   --commits N the last N non-merge commits that touched the corpus language, each scored against its parent at the limits in
//               DEFAULT_LIMITS. For each check, the share of those commits it reports anything on. The per-change thresholds are
//               probed the same way, which is exact for them: each is a plain count over its limit.
// The empty tree has no history, so at HEAD the two history checks are read from HEAD's own: hotspot flags each file that is one now,
// and co-change each file that has a partner it nearly always changes with, which a change touching it alone would be told about.
// Writes one JSON line.
//   node benchmarks/quality/calibrate-checks.mjs <repo> --corpus js|py|cs (--head | --commits 30)
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { listFiles } from '../../scripts/lib/git-tree.mjs';
import { scoreCoChanges } from '../../scripts/lib/quality/co-change.mjs';
import { isTest, qualityGate } from '../../scripts/lib/quality/gate.mjs';
import { hotspotsOf, readHistory } from '../../scripts/lib/quality/history.mjs';
import { DEFAULT_LIMITS, limitsFor } from '../../scripts/lib/quality/limits.mjs';
import { languageOf } from '../../scripts/lib/quality/parse.mjs';
import { unitsAtHead } from './check-units.mjs';

const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
const CORPUS_LANGUAGES = { js: ['javascript', 'typescript', 'tsx', 'css'], py: ['python'], cs: ['c-sharp'] };

// Each threshold the new checks hold: the rule it belongs to, where its limit is, the value that makes it report every measured item,
// and reach 1 for one whose finding's value is over the limit when it is at it rather than above it.
const KINDS = ['function', 'component', 'test'];
const STRUCTURE = [
  { rule: 'condition-complexity', key: 'conditions', groups: KINDS, probe: 0 },
  { rule: 'inheritance-depth', key: 'inheritance_depth', groups: ['design'], probe: 0 },
  { rule: 'class-cohesion', key: 'class_groups', groups: ['design'], probe: 0 },
  { rule: 'unused-interface-surface', key: 'surface_unused_percent', groups: ['design'], probe: 0 },
  { rule: 'trivial-comment', key: 'trivial_percent', groups: ['comments'], probe: 0 },
  { rule: 'repeated-short-copy', key: 'short_copies', groups: ['clones'], probe: 2, reach: 1 },
];
const PER_CHANGE = [
  { rule: 'export-growth', key: 'exports_added', groups: ['change'], probe: 0 },
  { rule: 'dependency-spread', key: 'package_files', groups: ['change'], probe: 0 },
  { rule: 'established-dependency-spread', key: 'package_files', groups: ['change'], probe: 0 },
  { rule: 'no-test-change', key: 'untested_lines', groups: ['change'], probe: 0 },
];

function probed(limits, thresholds) {
  for (const [group, t] of thresholds.flatMap((x) => x.groups.map((g) => [g, x]))) limits[group][t.key] = t.probe;
  return limits;
}

// The files hotspot and co-change flag at HEAD. Every file's complexity is read from file-cognitive, which the probe reports for all.
function historyAtHead(findings, files) {
  const history = readHistory(root, head);
  if (history.skipped) throw new Error(`the history checks need a full clone: ${history.skipped}`);
  const totals = findings.filter((f) => f.rule === 'file-cognitive' && files.has(f.file)).map((f) => ({ file: f.file, cognitive: f.value }));
  const ctx = { mode: 'project', limits: DEFAULT_LIMITS, repoFiles: [...files], violations: [], warnings: [] };
  for (const file of files) scoreCoChanges(ctx, history, new Map([[file, { status: 'M' }]]));
  return {
    hotspot: hotspotsOf(history, totals, DEFAULT_LIMITS.file.cognitive).length,
    'co-change': new Set([...ctx.violations, ...ctx.warnings].map((f) => f.file)).size,
  };
}

// A spread finding under the name it has at the defaults. Which of the two names a spread gets depends on how many files imported the
// package before the change against the limit, and under the probe the limit is 0, so the name is set again from the default limit.
const SPREAD = new Set(['dependency-spread', 'established-dependency-spread']);
function namedAtDefault(finding) {
  if (!SPREAD.has(finding.rule)) return finding;
  return { ...finding, rule: finding.importers_before > DEFAULT_LIMITS.change.package_files ? 'established-dependency-spread' : 'dependency-spread' };
}

// Whether a finding made under probe limits would be reported at the defaults.
function atDefault(finding, thresholds) {
  const t = thresholds.find((x) => x.rule === finding.rule);
  if (!t) return true;
  const group = t.groups.find((g) => g === finding.kind) ?? t.groups[0];
  return finding.value + (t.reach ?? 0) > DEFAULT_LIMITS[group][t.key];
}

const { values, positionals } = parseArgs({ allowPositionals: true, options: { corpus: { type: 'string' }, head: { type: 'boolean' }, commits: { type: 'string' } } });
const languages = CORPUS_LANGUAGES[values.corpus];
if (!languages) throw new Error('usage: calibrate-checks.mjs <repo> --corpus js|py|cs (--head | --commits N)');
const root = path.resolve(positionals[0]);
const git = (...a) => execFileSync('git', ['-c', 'core.quotePath=false', ...a], { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }).trim();
const mine = (file) => file === '.' || languages.includes(languageOf(file));
const head = git('rev-parse', 'HEAD');
const cache = new Map();

// The values each threshold's findings reached, by its key. Two rules can share one limit, and then their findings are read together.
function valuesOf(findings, thresholds) {
  const rulesOf = (key) => new Set(thresholds.filter((t) => t.key === key).map((t) => t.rule));
  return Object.fromEntries([...new Set(thresholds.map((t) => t.key))].map((key) => [key, findings.filter((f) => rulesOf(key).has(f.rule) && mine(f.file)).map((f) => f.value)]));
}

// The scored files by what a check can flag: product code, tests, TypeScript product code, and stylesheets.
function populationsOf(files) {
  const code = files.filter((f) => languageOf(f) !== 'css');
  const ts = (f) => ['typescript', 'tsx'].includes(languageOf(f));
  const product = code.filter((f) => !isTest(f));
  return { product: product.length, test: code.length - product.length, ts: product.filter(ts).length, css: files.length - code.length };
}

async function headPass() {
  const repoFiles = listFiles(root, head);
  const limits = probed(limitsFor('pr'), STRUCTURE);
  limits.file.cognitive = 0;
  const r = await qualityGate(root, { from: EMPTY_TREE, to: head, limits, repoFiles, cache, maxRepoFiles: Infinity, maxGraphFiles: Infinity });
  const notScored = new Set([...r.skipped, ...r.unanalyzed].map((x) => x.file));
  const files = repoFiles.filter(mine).filter((f) => !notScored.has(f));
  const findings = [...r.violations, ...r.warnings];
  const flagged = {};
  for (const f of findings.filter((x) => mine(x.file)).filter((x) => atDefault(x, STRUCTURE))) (flagged[f.rule] ??= new Set()).add(f.file);
  const share = Object.fromEntries(Object.entries(flagged).map(([rule, set]) => [rule, set.has('.') ? files.length : set.size]));
  const history = historyAtHead(findings, new Set(files));
  const units = await unitsAtHead({ root, head, files, findings: findings.filter((x) => mine(x.file)).filter((x) => atDefault(x, STRUCTURE)) });
  return { files: files.length, populations: populationsOf(files), functions: r.scored.functions, flagged: { ...share, ...history }, units, values: valuesOf(findings, STRUCTURE) };
}

// One commit's findings, or null when it touched no code of the corpus that the gate scored.
async function scoreCommit(sha, parent) {
  if (!git('diff', '--name-only', parent, sha).split('\n').filter(Boolean).some(mine)) return null;
  const r = await qualityGate(root, { from: parent, to: sha, limits: probed(limitsFor('commit'), PER_CHANGE), repoFiles: listFiles(root, sha), cache });
  return r.scored.files === 0 ? null : [...r.violations, ...r.warnings];
}

// Adds one scored commit's rules at the defaults, and the values its per-change thresholds reached, to the tally.
function tally(out, id, findings) {
  out.scored.push(id);
  for (const rule of new Set(findings.map(namedAtDefault).filter((f) => mine(f.file)).filter((f) => atDefault(f, PER_CHANGE)).map((f) => f.rule))) (out.examples[rule] ??= []).push(id);
  for (const [key, list] of Object.entries(valuesOf(findings, PER_CHANGE))) out.values[key].push(...list);
}

async function commitsPass(n) {
  const commits = git('log', '--no-merges', '--format=%H %P', '-n', String(n * 4)).split('\n').map((l) => l.split(' ')).filter((x) => x.length === 2);
  const out = { scored: [], examples: {}, values: Object.fromEntries(PER_CHANGE.map((t) => [t.key, []])) };
  for (const [sha, parent] of commits) {
    const findings = out.scored.length < n ? await scoreCommit(sha, parent) : null;
    if (findings) tally(out, sha.slice(0, 12), findings);
  }
  const flagged = Object.fromEntries(Object.entries(out.examples).map(([rule, list]) => [rule, list.length]));
  return { scored: out.scored.length, flagged, examples: out.examples, values: out.values };
}

const out = { repo: path.basename(root), corpus: values.corpus, head: head.slice(0, 12) };
if (values.head) out.at_head = await headPass();
if (values.commits) out.recent = await commitsPass(Number(values.commits));
process.stdout.write(`${JSON.stringify(out)}\n`);

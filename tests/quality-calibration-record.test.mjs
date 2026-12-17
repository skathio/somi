// The 5.5.0 calibration of the new gate checks: the record that holds each check's two shares on each corpus it applies to, and the
// split between checks that fail a change and checks that only advise.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { report } from '../scripts/lib/quality/findings.mjs';
import { resolveLimits } from '../scripts/lib/quality/limits.mjs';
import { REPO } from './helpers.mjs';
import { auditMoved, auditRemoved } from './audit-record.mjs';

const RECORDS = path.join(REPO, 'benchmarks', 'quality', 'records');
const EARLIER_RECORDS = new Set(['calibration-2026-11-06.md', 'calibration-2026-11-12.md', 'calibration-2026-11-12-python.md', 'follow-ups-2026-12.md', 'gate-escapes-2026-11-15.md']);

// The corpora, and the languages a finding on each one's files carries.
const CORPUS_LANGUAGES = Object.freeze({ js: ['javascript', 'typescript', 'tsx'], py: ['python'], cs: ['c-sharp'] });
const ALL = ['js', 'py', 'cs'];

// Each new check, by its rule name, and the corpora of the languages the research and the follow-up record give it. A stylesheet check
// and the coverage check have no corpus of their own, so they need a row on at least one.
const NEW_CHECKS = Object.freeze({
  'commented-out-code': ALL, 'todo-added': ALL, 'empty-function': ALL, 'unreachable-code': ['js', 'py'], 'identical-branches': ALL,
  'identical-functions': ALL, 'throw-literal': ['js'], 'broad-catch': ['py', 'cs'], 'rethrow-loses-stack': ['cs'], 'lost-cause': ['js', 'py'],
  'mutable-default': ['py'], 'unused-private-member': ALL, 'explicit-any': ['js'], 'non-null-assertion': ['js'], 'condition-complexity': ALL,
  'nested-ternary': ALL, 'magic-number': ALL, 'trivial-assertion': ALL, 'async-void': ['cs'], 'inheritance-depth': ALL, 'no-test-change': ALL,
  'css-duplicate-property': [], 'css-duplicate-selector': [], 'css-empty-block': [], 'css-shorthand-override': [], 'repeated-short-copy': ALL,
  'trivial-comment': ALL, 'degenerate-override': ALL, 'interface-widened': ALL, 'speculative-interface': ['js', 'py'],
  'contract-changed': ['js', 'py'], 'override-arity': ['js', 'py'], 'concrete-override': ALL, 'repeated-type-switch': ALL, 'module-state': ALL,
  'shared-code-changed': ['js'], 'unused-interface-surface': ['js', 'cs'], 'io-import-added': ALL, 'class-cohesion': ['js', 'py'],
  'flag-argument': ['js', 'py'], 'base-names-derived': ALL, 'export-growth': ALL, 'double-negative': ALL, 'env-read': ['js', 'py'],
  'scoped-short-name': ALL, 'query-name-writes': ALL, 'sleep-in-test': ALL, 'numbered-sibling-name': ALL, 'bare-error': ['js', 'py'],
  'null-collection': ALL, 'dependency-spread': ['js', 'py'], 'single-use-indirection': ALL, 'hotspot': ALL, 'co-change': ALL,
  'uncovered-added-lines': [],
});

const clean = (cell) => cell.replace(/[`*]/g, '').trim();
const ruleOf = (cell) => clean(cell).match(/^[a-z][a-z-]+/)?.[0];

// How a row names each corpus. A row that names none, or more than one, names no single corpus.
const CORPUS_NAMES = Object.freeze({ js: /\b(javascript|typescript|js)\b/i, py: /\bpython\b/i, cs: /c#|\bc-?sharp\b/i });

function corpusOf(cells) {
  const found = ALL.filter((corpus) => cells.some((c) => CORPUS_NAMES[corpus].test(c)));
  return found.length === 1 ? found[0] : null;
}

// One table row of a record as { rule, corpus, shares }, or null when it names none of the checks or no single corpus.
function rowOf(line, checks = NEW_CHECKS) {
  if (!line.trim().startsWith('|')) return null;
  const cells = line.split('|').slice(1, -1);
  const at = cells.findIndex((c) => Object.hasOwn(checks, ruleOf(c) ?? ''));
  if (at < 0) return null;
  const rest = cells.slice(at + 1);
  const corpus = corpusOf(rest);
  const shares = rest.map((c) => c.match(/(\d+(?:\.\d+)?)\s*%/)?.[1]).filter(Boolean).map(Number);
  return corpus ? { rule: ruleOf(cells[at]), corpus, shares } : null;
}

const rowsIn = (text) => text.split('\n').map((line) => rowOf(line)).filter(Boolean);

// The rule audit reads what each rule fired on, not how often it fires, so it is not a calibration record: tests/audit-record.mjs reads it.
function newRecords() {
  return fs.readdirSync(RECORDS).filter((f) => f.endsWith('.md') && !EARLIER_RECORDS.has(f) && !f.startsWith('audit-'))
    .map((f) => ({ file: f, rows: rowsIn(fs.readFileSync(path.join(RECORDS, f), 'utf8')) }))
    .filter((r) => r.rows.length > 0);
}

function theRecord() {
  const records = newRecords();
  assert.equal(records.length, 1, `one new record in benchmarks/quality/records/ holds the calibration, found ${records.map((r) => r.file).join(', ') || 'none'}`);
  return records[0].rows;
}

// Where a finding of a rule goes in a file of one language: 'fails' or 'advises'.
function placeOf(rule, language) {
  const ctx = { mode: 'project', violations: [], warnings: [] };
  report(ctx, { rule, file: 'x', line: 1, value: 1, limit: 0 }, language);
  return ctx.violations.length === 1 ? 'fails' : 'advises';
}

// A row's two shares, at HEAD and on recent commits, or null when it gives fewer than two.
const sharesOf = (row) => (row.shares.length >= 2 ? row.shares.slice(0, 2) : null);
const atMost5 = (row) => sharesOf(row)?.every((s) => s <= 5) ?? false;

const languagesOf = (rule) => (NEW_CHECKS[rule].length ? NEW_CHECKS[rule] : ALL).flatMap((c) => CORPUS_LANGUAGES[c]);

test('the new calibration record has one row for each new check on each corpus it applies to', () => {
  const rows = theRecord();
  for (const [rule, corpora] of Object.entries(NEW_CHECKS)) {
    const mine = rows.filter((r) => r.rule === rule);
    assert.ok(mine.length > 0, `${rule} has a row`);
    for (const corpus of corpora) assert.equal(mine.filter((r) => r.corpus === corpus).length, 1, `${rule} has one row on the ${corpus} corpus`);
  }
});

test('each row gives both shares: what the check flags at HEAD and the recent commits it would fail', () => {
  for (const row of theRecord()) {
    const shares = sharesOf(row);
    assert.ok(shares, `${row.rule} on ${row.corpus} gives two shares`);
    assert.ok(shares.every((s) => s >= 0 && s <= 100), `${row.rule} on ${row.corpus}: ${shares.join('% and ')}% are shares`);
  }
});

// The rule audit of 2026-12-17 supersedes this record for the rules it moved, so those are left out of the checks of where a rule goes.
test('a new check over 5% on a corpus is advice in every language, and its findings never fail a change', () => {
  for (const row of theRecord().filter((r) => sharesOf(r)?.every((s) => s > 5) && !auditMoved(r.rule))) {
    assert.equal(placeOf(row.rule, null), 'advises', `${row.rule} is over 5% on ${row.corpus}`);
    for (const language of languagesOf(row.rule)) assert.equal(placeOf(row.rule, language), 'advises', `${row.rule} in ${language}`);
  }
});

test('a new check at most 5% on every corpus it applies to fails a change in its languages', () => {
  const low = [...Map.groupBy(theRecord(), (r) => r.rule)].filter(([rule, mine]) => mine.every(atMost5) && !auditMoved(rule)).map(([rule]) => rule);
  for (const rule of low) {
    for (const language of languagesOf(rule)) assert.equal(placeOf(rule, language), 'fails', `${rule} is at most 5% everywhere, in ${language}`);
  }
});

test('the split between failing and advice is not configuration: a project config cannot make a failing finding advice', () => {
  const r = resolveLimits({ project: { quality: { advisory: ['condition-complexity'], 'condition-complexity': 'advice' } } });
  assert.ok(r.ignored.some((i) => i.where === 'project' && i.key === 'quality.advisory'), 'an advisory list in a project config is ignored and reported');
});

test('no new check is dropped but those the rule audit removed: every other one is still produced by the gate', () => {
  const dir = path.join(REPO, 'scripts', 'lib', 'quality');
  const source = fs.readdirSync(dir).filter((f) => f.endsWith('.mjs')).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
  for (const rule of Object.keys(NEW_CHECKS).filter((x) => !auditRemoved(x))) assert.ok(source.includes(`'${rule}'`), `${rule} is still in the gate`);
});

// The disguise and test-size checks, calibrated in a record of their own after the 5.5.0 one.
const DELIVER_CHECKS = Object.freeze({ 'disguised-condition': ['js'], 'single-item-chain': ['js'], 'test-heavy-change': ALL, 'test-files-added': ALL });

const deliverRows = (rule) => fs.readFileSync(path.join(RECORDS, 'calibration-2026-12-deliver.md'), 'utf8').split('\n')
  .map((line) => rowOf(line, DELIVER_CHECKS)).filter((r) => r?.rule === rule);

test('the disguise and test-size record holds one row per corpus for each of its checks', () => {
  for (const [rule, corpora] of Object.entries(DELIVER_CHECKS)) assert.deepEqual(deliverRows(rule).map((r) => r.corpus).sort(), [...corpora].sort(), rule);
});

test('the disguise checks fail or advise as their own record\'s shares say', () => {
  for (const [rule, corpora] of Object.entries(DELIVER_CHECKS).filter(([rule]) => !auditMoved(rule))) {
    const place = deliverRows(rule).every(atMost5) ? 'fails' : 'advises';
    for (const corpus of corpora) for (const language of CORPUS_LANGUAGES[corpus]) assert.equal(placeOf(rule, language), place, `${rule} in ${language}`);
  }
});

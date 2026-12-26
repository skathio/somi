#!/usr/bin/env node
// Measures the gate's default lint rules on one calibration project, for the record that decides which of them are errors. Two passes:
//   HEAD        every file the gate scores, linted whole. For each rule, how many product files and how many test files it flags.
//   --commits N the last N non-merge commits that touched the corpus language, each scored by the gate against its parent. For each
//               rule, on how many of those commits it reports anything on an added line.
// Only the linter of the corpus is run, with SoMi's defaults alone. clang-tidy must be installed first, with `somi linters install`.
// Writes one JSON line.
//   node benchmarks/quality/calibrate-linters.mjs <repo> --corpus js|py|cs|cpp [--commits 30]
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { filesAt, listFiles } from '../../scripts/lib/git-tree.mjs';
import { isTest, qualityGate, skipped } from '../../scripts/lib/quality/gate.mjs';
import { limitsFor } from '../../scripts/lib/quality/limits.mjs';
import { LINT_DEFAULTS } from '../../scripts/lib/quality/lint-settings.mjs';
import { scoreLint } from '../../scripts/lib/quality/lint.mjs';
import { MAX_FILE_BYTES, languageOf } from '../../scripts/lib/quality/parse.mjs';

const CORPUS_LANGUAGES = { js: ['javascript', 'typescript', 'tsx'], py: ['python'], cs: ['c-sharp'], cpp: ['cpp'] };
const EVERY_LINE = [[1, Infinity]];

const { values, positionals } = parseArgs({ allowPositionals: true, options: { corpus: { type: 'string' }, commits: { type: 'string', default: '30' } } });
const languages = CORPUS_LANGUAGES[values.corpus];
if (!languages || !positionals[0]) throw new Error('usage: calibrate-linters.mjs <repo> --corpus js|py|cs|cpp [--commits N]');
const root = path.resolve(positionals[0]);
const git = (...a) => execFileSync('git', ['-c', 'core.quotePath=false', ...a], { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }).trim();
const head = git('rev-parse', 'HEAD');
const mine = (file) => languages.includes(languageOf(file));

// The linters' findings of a report. One that did not run would read as a rule that never fires, so it ends the calibration.
function lintOf({ violations, warnings }) {
  const all = [...violations, ...warnings];
  const broken = all.find((f) => f.rule === 'lint-failed' || f.rule === 'lint-unavailable');
  if (broken) throw new Error(broken.message);
  return all.filter((f) => f.rule.startsWith('lint:') && mine(f.file));
}

// The files a rule can flag: product code and tests, and of each those in TypeScript, which some rules read alone.
function populationsOf(files) {
  const count = (list) => ({ all: list.length, ts: list.filter((f) => languageOf(f) !== 'javascript').length });
  return { product: count(files.filter((f) => !isTest(f))), test: count(files.filter(isTest)) };
}

async function headPass() {
  const texts = filesAt(root, head, listFiles(root, head).filter(mine));
  const files = [...texts].filter(([file, text]) => !skipped(file, text) && Buffer.byteLength(text) <= MAX_FILE_BYTES).map(([file, text]) => ({ file, text, added: EVERY_LINE }));
  const ctx = { root, lint: LINT_DEFAULTS, violations: [], warnings: [], unanalyzed: [] };
  await scoreLint(ctx, files);
  const flagged = Object.fromEntries([...Map.groupBy(lintOf(ctx), (f) => f.rule)].map(([rule, found]) => {
    const hit = [...new Set(found.map((f) => f.file))];
    const tests = hit.filter(isTest).length;
    return [rule, { findings: found.length, product: hit.length - tests, test: tests, example: `${found[0].file}:${found[0].line}` }];
  }));
  // A file the linter could not follow holds no finding, so it is not counted as one a rule passed over.
  const unreadable = new Set(ctx.unanalyzed.map((u) => u.file));
  return { files: populationsOf(files.map((f) => f.file).filter((f) => !unreadable.has(f))), unreadable: [...unreadable], flagged };
}

// The rules one commit's added lines set off, or null when it touched no code of the corpus that the gate scored.
async function commitRules(sha, parent) {
  if (!git('diff', '--name-only', parent, sha).split('\n').some(mine)) return null;
  const r = await qualityGate(root, { from: parent, to: sha, limits: limitsFor('commit'), lint: LINT_DEFAULTS });
  return r.scored.files === 0 ? null : new Set(lintOf(r).map((f) => f.rule));
}

async function commitsPass(wanted) {
  const flagged = {};
  let scored = 0;
  for (const [sha, parent] of git('log', '--no-merges', '--format=%H %P').split('\n').map((l) => l.split(' ')).filter((x) => x.length === 2)) {
    if (scored === wanted) break;
    const rules = await commitRules(sha, parent);
    if (!rules) continue;
    scored += 1;
    for (const rule of rules) (flagged[rule] ??= []).push(sha.slice(0, 12));
  }
  return { scored, flagged };
}

process.stdout.write(`${JSON.stringify({ repo: path.basename(root), corpus: values.corpus, head: head.slice(0, 12), at_head: await headPass(), recent: await commitsPass(Number(values.commits)) })}\n`);

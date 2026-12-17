// quality/coverage.mjs: `uncovered-added-lines`, a follow-up of the 2026-12 research (Clean Code T2, use a coverage tool). When the
// project has a coverage report of its own, lcov.info as JavaScript tools write it or Cobertura's coverage.xml as coverage.py and
// coverlet write it, each line the change added that the report marks as run 0 times is reported. With no report it says nothing: the
// gate never runs the tests itself. A report older than a file it covers was made before the change, so its line numbers no longer
// match, and then the check says in the warnings that it was skipped. A report is looked for at the project's root and in each folder
// above a changed file, because a package of a monorepo writes its report in its own folder and names its files from there.

import fs from 'node:fs';
import path from 'node:path';
import { filesAt } from '../git-tree.mjs';
import { placed, reportsIn } from './coverage-files.mjs';
import { addHits, readLcov } from './coverage-reports.mjs';
import { readCobertura } from './coverage-cobertura.mjs';
import { inAdded, report } from './findings.mjs';
import { skippedWarning } from './history.mjs';

const RULE = 'uncovered-added-lines';
const SKIPPED = 'coverage-report';
// A report is read whole, so one past this size is not read at all.
const MAX_REPORT_BYTES = 64 * 1024 * 1024;

// A report made before a file it covers was last written.
function staleFor(root, found, files) {
  return files.some((file) => {
    try { return fs.statSync(path.join(root, file)).mtimeMs > found.mtime; } catch { return false; }
  });
}

// A report's text, or null with a warning when it cannot be read.
function readReport(ctx, found) {
  try { return fs.readFileSync(path.join(ctx.root, found.name), 'utf8'); } catch {
    ctx.warnings.push({ ...skippedWarning(RULE, `${found.name} could not be read`, SKIPPED), file: found.name });
    return null;
  }
}

// A file's text with each CRLF line end read as LF. Git may hold a file with LF and check it out with CRLF (eol=crlf, core.autocrlf), and
// the two number their lines alike, so a report of either is of the other. A lone CR is left as it is.
const lf = (text) => (typeof text === 'string' ? text.replace(/\r\n/g, '\n') : text);

// The report is of the working tree, so it says nothing of a change whose files the working tree does not hold as the change has them.
// Line ends alone do not count as a difference. Only a plain file is read, so a committed link cannot point the read anywhere else.
function notOfChange(ctx, files) {
  const missing = files.filter((file) => !ctx.after.has(file));
  const after = new Map([...ctx.after, ...(missing.length ? filesAt(ctx.root, ctx.to, missing) : [])]);
  return files.some((file) => {
    const full = path.join(ctx.root, file);
    try { return !fs.lstatSync(full).isFile() || lf(fs.readFileSync(full, 'utf8')) !== lf(after.get(file)); } catch { return true; }
  });
}

// Each changed file's lines and their hits, from every report that is current. A report too large to read, older than a changed file it
// covers, or of files the working tree holds otherwise than the change does, is left out with a warning.
function hitsOfChange(ctx, changed) {
  const roots = [...new Set([ctx.root, fs.realpathSync(ctx.root)])];
  const hits = new Map();
  for (const found of reportsIn(ctx.root, changed)) {
    for (const [file, lines] of touchedBy(ctx, { found, changed, roots })) for (const [line, n] of lines) addHits(hits, file, line, n);
  }
  return hits;
}

// One report's [file, hits by line] for each file of the change it covers, or none, with a warning that says why, when it is left out.
function touchedBy(ctx, { found, changed, roots }) {
  const skip = (why) => { ctx.warnings.push({ ...skippedWarning(RULE, `${found.name} ${why}`, SKIPPED), file: found.name }); return []; };
  if (found.size > MAX_REPORT_BYTES) return skip(`is over ${MAX_REPORT_BYTES} bytes`);
  const text = readReport(ctx, found);
  if (text === null) return [];
  const own = new Map();
  const wanted = (f) => changed.has(placed(found, f, changed));
  if (found.format === 'lcov') readLcov(text, roots, own, wanted);
  else readCobertura(text, { root: ctx.root, roots, wanted }, own);
  const touched = [...own].map(([file, lines]) => [placed(found, file, changed), lines]).filter(([file]) => changed.has(file) && !changed.get(file).status.startsWith('D'));
  const files = touched.map(([file]) => file);
  if (staleFor(ctx.root, found, files)) return skip('is older than the files it covers');
  if (notOfChange(ctx, files)) return skip('is of files the working tree holds otherwise than the change does');
  return touched;
}

/** Each added line a coverage report marks as never run, as advice. Silent when the project has no report. */
export function scoreCoverage(ctx, changed) {
  // A benchmark draw is scored from its trees alone, and a report on the disk is not of them.
  if (ctx.mode === 'benchmark') return;
  for (const [file, lines] of hitsOfChange(ctx, changed)) {
    const change = changed.get(file);
    if (change.status.startsWith('D')) continue;
    const unhit = [...lines].filter(([line, n]) => n === 0 && inAdded(change.added, line)).map(([line]) => line).sort((a, b) => a - b);
    for (const line of unhit) report(ctx, { rule: RULE, file, line, value: 0, limit: 1, message: 'an added line the coverage report marks as never run' });
  }
}

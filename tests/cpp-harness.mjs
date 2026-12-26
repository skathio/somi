// What the C++ tests share: one parse of a C++ text as the gate reads it, and a repository with a first commit to score a change in.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { listFiles, snapshotTree } from '../scripts/lib/git-tree.mjs';
import { qualityGate } from '../scripts/lib/quality/gate.mjs';
import { DEFAULT_LIMITS } from '../scripts/lib/quality/limits.mjs';
import { unitsOf } from '../scripts/lib/quality/metrics.mjs';
import { parseSource } from '../scripts/lib/quality/parse.mjs';
import { makeRepo, writeFiles } from './helpers.mjs';

export const CLOCK = '2031-01-01T00:00:00Z';
export const times = (n, make) => Array.from({ length: n }, (_, i) => make(i));

export async function parseCpp(code, file = 'src/a.cpp') {
  const parsed = await parseSource(file, code);
  assert.ok(parsed?.tree, `${file} is parsed as C++`);
  return parsed;
}

export async function unitsIn(code, { file = 'src/a.cpp', isTest = false } = {}) {
  const parsed = await parseCpp(code, file);
  try {
    assert.deepEqual(parsed.errors, [], `the fixture is valid C++: ${code}`);
    return unitsOf(parsed.tree, { file, isTest });
  } finally { parsed.tree.delete(); }
}

// These tests are about the gate's own rules, so what a linter found, or that one is not installed here, is left out.
const own = (findings) => findings.filter((f) => !f.rule.startsWith('lint'));
function ownFindings(report) {
  const [violations, warnings] = [own(report.violations), own(report.warnings)];
  return { ...report, violations, warnings, ok: violations.length === 0 };
}

/** A repository whose first commit holds `files`: write() changes the working tree and gate() scores the change against that commit. */
export function cppRepo(t, files = { 'README.txt': 'base\n' }) {
  const dir = makeRepo(t, files);
  const from = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
  const gate = async (options = {}) => {
    const to = snapshotTree(dir);
    return ownFindings(await qualityGate(dir, { from, to, limits: DEFAULT_LIMITS, now: CLOCK, repoFiles: listFiles(dir, to), ...options }));
  };
  return { dir, write: (more) => writeFiles(dir, more), gate };
}

/** The gate's report on adding `files` to a repository whose first commit holds `base`. */
export async function gateOn(t, files, base) {
  const r = cppRepo(t, base);
  r.write(files);
  return r.gate();
}

export const everyFinding = (report) => [...report.violations, ...report.warnings];
export const ofRule = (report, rule) => everyFinding(report).filter((f) => f.rule === rule);

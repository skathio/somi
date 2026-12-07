// quality/coverage-reports.mjs: the coverage reports the `uncovered-added-lines` check reads, as hits per line of each file they name.
// This file reads lcov.info, as JavaScript tools write it, and holds what both formats share; coverage-cobertura.mjs reads Cobertura's
// coverage.xml. A path a report names is read as a path in the repository, and one outside it is dropped.

import path from 'node:path';

// A path a report names, as a path in the repository, or null when it is outside it.
export function repoPath(roots, name) {
  const slashed = name.trim().replace(/\\/g, '/');
  if (!path.isAbsolute(slashed)) {
    const rel = path.posix.normalize(slashed).replace(/^\.\//, '');
    return rel === '..' || rel.startsWith('../') ? null : rel;
  }
  for (const root of roots) {
    const rel = path.relative(root, slashed).split(path.sep).join('/');
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return rel;
  }
  return null;
}

// A record's hit count, or NaN when it is not a whole number of zero or more, which no record counts as.
export const hitCount = (s) => (/^\s*\d+\s*$/.test(s ?? '') ? Number(s) : NaN);

// Each line's hits, the most any record gives it, so a line run by any test counts as run. A record whose hits are not a count is
// dropped, since a line it names was not shown to be unrun.
export function addHits(hits, file, line, n) {
  if (!file || !Number.isInteger(line) || !Number.isInteger(n) || n < 0) return;
  if (!hits.has(file)) hits.set(file, new Map());
  const lines = hits.get(file);
  lines.set(line, Math.max(lines.get(line) ?? 0, n));
}

// lcov: SF names the file, DA:<line>,<hits> each line, end_of_record ends the file. `wanted` says which files of the repository the caller
// reads hits for, by default every one, so a large report keeps only the lines of the files a change touched.
export function readLcov(text, roots, hits, wanted = () => true) {
  let file = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('SF:')) {
      const named = repoPath(roots, line.slice(3));
      file = named && wanted(named) ? named : null;
    }
    else if (line === 'end_of_record') file = null;
    else if (line.startsWith('DA:')) {
      const [at, n] = line.slice(3).split(',');
      if (file) addHits(hits, file, Number(at), hitCount(n));
    }
  }
}

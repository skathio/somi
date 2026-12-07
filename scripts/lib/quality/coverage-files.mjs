// quality/coverage-files.mjs: where the `uncovered-added-lines` check looks for a project's coverage reports. A report is looked for at
// the project's root and in each folder above a changed file, because a package of a monorepo writes its report in its own folder and
// names its files from there. Only those folders are searched, four names in each, so looking for a report costs no more than the
// change is large, however large the repository is.

import fs from 'node:fs';
import path from 'node:path';

// Where the tools write their report by default, relative to the folder they ran in.
const REPORTS = [['coverage/lcov.info', 'lcov'], ['lcov.info', 'lcov'], ['coverage.xml', 'cobertura'], ['coverage/coverage.xml', 'cobertura']];

// The project's root, then every folder above a changed file, outermost first. A report in pkg/coverage/ is met from pkg first, which
// is the folder its tool ran in.
function foldersOf(changed) {
  const folders = new Set(['']);
  for (const file of changed.keys()) {
    for (let dir = path.posix.dirname(file); dir !== '.' && !folders.has(dir); dir = path.posix.dirname(dir)) folders.add(dir);
  }
  return [...folders].sort((a, b) => a.length - b.length);
}

// A plain file's stat, or null for a link, a folder, nothing at all, or a file a linked folder places outside the project: the
// repository says where a report is, and a link it commits must not make the gate read a file elsewhere on the machine.
function plainFile(file, realRoot) {
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile()) return null;
    const rel = path.relative(realRoot, fs.realpathSync(file));
    return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? stat : null;
  } catch { return null; }
}

/** The reports that exist as plain files in the folders of a change, each { name, folder, format, mtime, size }, a report named once. */
export function reportsIn(root, changed) {
  const candidates = foldersOf(changed).flatMap((folder) => REPORTS.map(([report, format]) => ({ name: path.posix.join(folder, report), folder, format })));
  // The same file can be reached from two folders. The outermost one is kept, which a later entry of a map would replace.
  const byName = new Map(candidates.reverse().map((c) => [c.name, c]));
  const realRoot = fs.realpathSync(root);
  const found = [];
  for (const candidate of byName.values()) {
    const stat = plainFile(path.join(root, candidate.name), realRoot);
    if (stat) found.push({ ...candidate, mtime: stat.mtimeMs, size: stat.size });
  }
  return found;
}

/**
 * A file as a report in a folder names it: from that folder when the change holds such a file, as a tool run inside a package writes
 * it, and from the project's root otherwise.
 */
export function placed(found, file, changed) {
  const inFolder = path.posix.join(found.folder, file);
  return found.folder && changed.has(inFolder) ? inFolder : file;
}

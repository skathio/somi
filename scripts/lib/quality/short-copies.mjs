// quality/short-copies.mjs: repeated-short-copy, for JavaScript and TypeScript together, Python and C#: an exact copy of six lines or
// more inside functions, which a change makes occur in three places or more. The copy rule in clones.mjs asks for 100 tokens and
// matches names and literals loosely, because shorter loose matches were mostly common idioms; this one asks for the exact text, its
// indentation left out (Heitlager, Kuipers and Visser's six-line blocks), a floor of tokens, and a third copy, so a pair of similar
// lines is not enough. A copy is reported where the change added it, when the change raised how often it occurs. Copies are compared
// in product code only, as clones are.

import { placeInOld } from './clones.mjs';
import { overlaps } from './findings.mjs';
import { DEFAULT_LIMITS } from './limits.mjs';

export { windowsOf } from './copy-windows.mjs';

function occurrences(files) {
  const by = new Map();
  for (const f of files) for (const w of f.windows ?? []) { if (!by.has(w.key)) by.set(w.key, []); by.get(w.key).push({ file: f.file, ...w }); }
  return by;
}

// Windows that overlap in one file are one copy, reported on its first line.
function merged(found) {
  const out = [];
  for (const f of found.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)) {
    const last = out.at(-1);
    if (last && last.file === f.file && f.line <= last.end) last.end = Math.max(last.end, f.end); else out.push({ ...f });
  }
  return out;
}

// Whether `o`, a window in a touched file, stood where a window was before the change that already occurred `copies` times or more: an
// edit to a copy that was already repeated, such as one rewrite made across its copies, keeps their number and makes none. The window is
// placed in the old file through `toOld`, the file's map from new lines to old, by placeInOld, since a rewrite can change every line of
// the window itself. A window that spans fewer old lines than it has holds lines the change inserted, so it is a new copy.
function editedCopy({ o, toOld, old, was, copies }) {
  if (!toOld || !old) return false;
  const lines = o.end - o.line + 1;
  const span = placeInOld(toOld)(o.line, lines);
  if (span.lines < lines) return false;
  const w = old.find((x) => x.line === span.line);
  return Boolean(w) && (was.get(w.key)?.length ?? 0) >= copies;
}

/**
 * The copies a change made occur a third time or more, within one language family. after and before are the touched product files as
 * they are and were, each { file, windows, added?, toOld? }, and rest the untouched ones. copies is quality.clones.short_copies.
 */
export function findShortCopies({ after, before = [], rest = [], copies = DEFAULT_LIMITS.clones.short_copies }) {
  const now = occurrences([...after, ...rest]);
  const was = occurrences([...before, ...rest]);
  const added = new Map(after.map((f) => [f.file, f.added ?? []]));
  const toOld = new Map(after.map((f) => [f.file, f.toOld]));
  const oldWindows = new Map(before.map((f) => [f.file, f.windows ?? []]));
  const made = (o) => added.has(o.file) && overlaps(added.get(o.file), o.line, o.end) && !editedCopy({ o, toOld: toOld.get(o.file), old: oldWindows.get(o.file), was, copies });
  const found = [];
  for (const [key, list] of now) {
    if (list.length < copies || list.length <= (was.get(key)?.length ?? 0)) continue;
    for (const o of list.filter(made)) {
      const other = list.find((x) => x.file !== o.file || x.line !== o.line);
      found.push({ file: o.file, line: o.line, end: o.end, value: list.length, other: { file: other.file, line: other.line } });
    }
  }
  return merged(found).map(({ end, ...f }) => ({ rule: 'repeated-short-copy', ...f, limit: copies - 1 }));
}

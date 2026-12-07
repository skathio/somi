// quality/short-copies.mjs: repeated-short-copy, for JavaScript and TypeScript together, Python and C#: an exact copy of six lines or
// more inside functions, which a change makes occur in three places or more. The copy rule in clones.mjs asks for 100 tokens and
// matches names and literals loosely, because shorter loose matches were mostly common idioms; this one asks for the exact text, its
// indentation left out (Heitlager, Kuipers and Visser's six-line blocks), a floor of tokens, and a third copy, so a pair of similar
// lines is not enough. A copy is reported where the change added it, when the change raised how often it occurs. Copies are compared
// in product code only, as clones are.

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

/**
 * The copies a change made occur a third time or more, within one language family. after and before are the touched product files as
 * they are and were, each { file, windows, added? }, and rest the untouched ones. copies is quality.clones.short_copies.
 */
export function findShortCopies({ after, before = [], rest = [], copies = DEFAULT_LIMITS.clones.short_copies }) {
  const now = occurrences([...after, ...rest]);
  const was = occurrences([...before, ...rest]);
  const added = new Map(after.map((f) => [f.file, f.added ?? []]));
  const found = [];
  for (const [key, list] of now) {
    if (list.length < copies || list.length <= (was.get(key)?.length ?? 0)) continue;
    for (const o of list.filter((x) => added.has(x.file) && overlaps(added.get(x.file), x.line, x.end))) {
      const other = list.find((x) => x.file !== o.file || x.line !== o.line);
      found.push({ file: o.file, line: o.line, end: o.end, value: list.length, other: { file: other.file, line: other.line } });
    }
  }
  return merged(found).map(({ end, ...f }) => ({ rule: 'repeated-short-copy', ...f, limit: copies - 1 }));
}

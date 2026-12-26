// quality/clones.mjs: copied code in what a change adds. Tokens come from the parse tree with names and literals normalised, so a copy
// with its variables renamed still matches (Type-1 and Type-2 clones). Whole windows of the full size find exact copies. Short seed
// windows are also chained, with small gaps allowed, into one copied region, so a copy with a line changed or inserted is still one copy
// (a near-miss, Type-3 clone).
// A seed that also appears elsewhere, in the rest of the repository or in another part of the change, and more often than before the
// change, is copied. The copies of an access check that drifted apart on one task are exactly this.

import crypto from 'node:crypto';

const NAMES = new Set(['identifier', 'property_identifier', 'shorthand_property_identifier', 'shorthand_property_identifier_pattern', 'type_identifier', 'private_property_identifier', 'statement_identifier', 'field_identifier', 'namespace_identifier']);
const LITERALS = new Set(['string', 'template_string', 'number', 'regex', 'string_fragment',
  'string_literal', 'verbatim_string_literal', 'raw_string_literal', 'interpolated_string_expression', 'integer_literal', 'real_literal', 'character_literal', 'integer', 'float', 'number_literal', 'char_literal']);

const FUNCTIONS = new Set(['function_declaration', 'function_expression', 'function', 'arrow_function', 'method_definition', 'generator_function_declaration', 'generator_function',
  'method_declaration', 'constructor_declaration', 'operator_declaration', 'conversion_operator_declaration', 'local_function_statement', 'lambda_expression', 'anonymous_method_expression', 'accessor_declaration', 'function_definition']);

// A seed is this many tokens. Two seeds of one copy may be this far apart, and the copy may shift by this much against the original,
// which is a changed or inserted line or two. A copied region must still match this share of its tokens.
const SEED = 20;
const GAP = 20;
const SHIFT = 12;
const COVERAGE = 0.8;
// A seed found in more places than this before the change is an idiom of the language or the codebase, not a copy of one piece of
// logic. It is judged before the change, so making many copies at once cannot turn the copies into an idiom. Only this many of a seed's
// places are chained, which bounds the work and is enough to find one original.
const COMMON = 24;

/**
 * [{ t, row }] for the code inside functions: names become ID, literals LIT, everything else its own text. Comments are dropped, and so
 * is code outside any function: a repeated config object or table is data, not the copied logic this looks for.
 */
export function tokensOf(tree) {
  const out = [];
  const visit = (n, inside) => {
    if (n.type === 'comment') return;
    const within = inside || FUNCTIONS.has(n.type);
    if (!within) { for (const c of n.children) visit(c, false); return; }
    if (LITERALS.has(n.type)) { out.push({ t: 'LIT', row: n.startPosition.row + 1 }); return; }
    if (n.childCount === 0) { if (n.text.trim() !== '') out.push({ t: NAMES.has(n.type) ? 'ID' : n.text, row: n.startPosition.row + 1 }); return; }
    for (const c of n.children) visit(c, true);
  };
  visit(tree.rootNode, false);
  return out;
}

const hash = (tokens) => crypto.createHash('sha1').update(tokens.map((x) => x.t).join('\u0001')).digest('base64');

/** Every window of `size` tokens: [{ hash, first, last, at }] with first and last rows. */
export function windows(tokens, size) {
  const out = [];
  for (let i = 0; i + size <= tokens.length; i++) out.push({ hash: hash(tokens.slice(i, i + size)), first: tokens[i].row, last: tokens[i + size - 1].row, at: i });
  return out;
}

const seedOf = (f) => Math.min(SEED, f.size);

function index(files, sizeOf) {
  const m = new Map();
  for (const f of files) {
    for (const w of windows(f.tokens, sizeOf(f))) {
      const list = m.get(w.hash);
      if (list) list.push({ file: f.file, at: w.at }); else m.set(w.hash, [{ file: f.file, at: w.at }]);
    }
  }
  return m;
}

// Whether a window is a new copy: it occurs at least twice after the change, and more often than before it.
function counter(files) {
  const { after, before, rest, sizeOf } = files;
  const old = index([...before, ...rest], sizeOf);
  const now = index([...after, ...rest], sizeOf);
  const count = (m, h) => m.get(h)?.length ?? 0;
  return { isNew: (h) => count(now, h) >= 2 && count(now, h) > count(old, h), isIdiom: (h) => count(old, h) > COMMON, places: (h) => now.get(h) ?? [] };
}

// Whole copies: runs of consecutive new windows of the full size, each with one other place it occurs. A window this long is not an
// idiom, so every copy is found however many there are.
function exactRuns(f, { isNew, places }) {
  const runs = [];
  let run = null;
  for (const w of windows(f.tokens, f.size)) {
    if (run && isNew(w.hash) && w.at === run.end + 1) { run.end = w.at; continue; }
    if (run) runs.push(run);
    const other = isNew(w.hash) ? places(w.hash).find((c) => c.file !== f.file || Math.abs(c.at - w.at) >= f.size) : null;
    run = other ? { first: w.at, end: w.at, other: other.file, to: other.at } : null;
  }
  if (run) runs.push(run);
  return runs.map((r) => ({ first: r.first, last: r.end + f.size - 1, other: r.other, to: r.to, similarity: 1 }));
}

// Seeds of one file chained into regions. Each point is a seed at `at` matching `other` at `to`. A point joins a chain in the same other
// file when it follows closely and keeps about the same offset; otherwise it starts a new chain. A chain left too far behind is closed,
// so each point is compared only with the chains still open near it.
function chains(points, seed) {
  const open = new Map();
  const done = [];
  for (const p of points.sort((a, b) => a.at - b.at)) {
    const delta = p.to - p.at;
    const live = (open.get(p.other) ?? []).filter((c) => p.at - c.last <= seed + GAP || !done.push(c));
    const chain = live.find((c) => Math.abs(delta - c.delta) <= SHIFT);
    if (chain) { chain.last = p.at; chain.delta = delta; chain.seeds.push(p.at); }
    else live.push({ other: p.other, first: p.at, firstTo: p.to, last: p.at, delta, seeds: [p.at] });
    open.set(p.other, live);
  }
  return [...done, ...[...open.values()].flat()];
}

function covered(seeds, seed) {
  let n = 0;
  let end = -1;
  for (const s of seeds) { n += Math.min(seed, s + seed - 1 - end); end = s + seed - 1; }
  return n;
}

// Near copies: seeds chained into regions at least `size` tokens long that mostly match.
function nearRegions(f, { isNew, isIdiom, places }) {
  const seed = seedOf(f);
  const points = [];
  for (const w of windows(f.tokens, seed)) {
    if (!isNew(w.hash) || isIdiom(w.hash)) continue;
    // The first COMMON places that are elsewhere, without filtering every place: a seed the change repeats thousands of times would
    // otherwise cost each of its windows thousands of checks, and the gate's time would grow with the square of the change.
    let taken = 0;
    for (const p of places(w.hash)) {
      if (p.file === f.file && Math.abs(p.at - w.at) < f.size) continue;
      points.push({ at: w.at, other: p.file, to: p.at });
      if (++taken === COMMON) break;
    }
  }
  return chains(points, seed)
    .map((c) => ({ first: c.first, last: c.last + seed - 1, other: c.other, to: c.firstTo, span: c.last + seed - c.first, cover: covered(c.seeds, seed) }))
    .filter((c) => c.span >= f.size && c.cover / c.span >= COVERAGE)
    .map((c) => ({ ...c, similarity: Number((c.cover / c.span).toFixed(2)) }));
}

// An exact copy is one the change made only if most of its short seeds are new as well. The same line added to code that was already
// copied makes every full window around it new, while the seeds away from it were copies before: the change kept the copies and made
// none. On a template codebase that charged one added field with 72 copies.
function madeHere(f, run, near) {
  const seed = seedOf(f);
  const seeds = windows(f.tokens.slice(run.first, run.last + 1), seed);
  return seeds.filter((w) => near.isNew(w.hash)).length >= COVERAGE * seeds.length;
}

// Kept regions never overlap, so sorted by their first token they are sorted by their last too, and the one region that can overlap a
// candidate is the last to start at or before the candidate's end: one binary search instead of a check against every region kept.
function overlapsKept(sorted, r) {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid].first <= r.last) lo = mid + 1; else hi = mid; }
  return lo > 0 && sorted[lo - 1].last >= r.first;
}

// One finding per stretch of a file, the longest region first, so a near copy that holds an exact stretch is reported whole.
function copiedRegions(f, { exact, near, others }) {
  const kept = [];
  const sorted = [];
  const made = exactRuns(f, exact).filter((r) => madeHere(f, r, near));
  const candidates = [...made, ...nearRegions(f, near)].sort((a, b) => (b.last - b.first) - (a.last - a.first));
  for (const r of candidates) {
    if (overlapsKept(sorted, r)) continue;
    kept.push(r);
    let at = sorted.length;
    while (at > 0 && sorted[at - 1].first > r.first) at--;
    sorted.splice(at, 0, r);
  }
  return kept.map((r) => ({ file: f.file, line: f.tokens[r.first].row, last: f.tokens[r.last].row, other: { file: r.other, line: others.get(r.other)?.tokens[r.to]?.row ?? 1 }, similarity: r.similarity }));
}

/**
 * Copies a change made. A window is a new copy when it occurs more often after the change than before it, which does not depend on how
 * git pairs the changed lines. after and before are the touched files in each version, rest the files the change did not touch; each is
 * [{ file, tokens, size }]. Returns one finding per copied region: { file, line, lines, other: { file, line }, similarity }.
 */
export function findClones({ after, before = [], rest = [] }) {
  const exact = counter({ after, before, rest, sizeOf: (f) => f.size });
  const near = counter({ after, before, rest, sizeOf: seedOf });
  const others = new Map([...rest, ...after].map((f) => [f.file, f]));
  const findings = after.flatMap((f) => copiedRegions(f, { exact, near, others }));
  // Two copies that are both in the change would each be reported against the other: keep the later one. Findings are looked up by
  // file and line, so a change with thousands of copies is not compared pair by pair.
  const mirrors = (x, y) => y.file === x.other.file && Math.abs(y.line - x.other.line) <= 1 && y.other.file === x.file && Math.abs(y.other.line - x.line) <= 1;
  const later = (x, y) => x.file > y.file || (x.file === y.file && x.line > y.line);
  const at = new Map();
  for (const y of findings) {
    const key = `${y.file}\0${y.line}`;
    const list = at.get(key);
    if (list) list.push(y); else at.set(key, [y]);
  }
  const around = (x) => [-1, 0, 1].flatMap((d) => at.get(`${x.other.file}\0${x.other.line + d}`) ?? []);
  return findings.filter((x) => !around(x).some((y) => y !== x && mirrors(x, y) && later(y, x))).map(({ file, line, last, other, similarity }) => ({ file, line, lines: last - line + 1, other, similarity }));
}

// A line of a file's new version placed in its old one: through the nearest line at or above it that the change kept, at the same
// distance below it, so a line the change rewrote lands where the line it replaced stood. A file the change did not touch is the same.
// Where a region of a changed file lay in its old version, through toOld, the file's map from new lines to old. Its first line is placed
// from the nearest kept line at or above it, and its last from the nearest kept line at or below it, so a block the change inserted spans
// few or no old lines, and a block it rewrote in place spans as many old lines as it had. With no map the file is taken as unchanged.
const FAR = 100000;
export function placeInOld(toOld) {
  if (!toOld) return (line, lines) => ({ line, lines });
  const up = (line) => {
    for (let at = line; at >= 1; at--) { const was = toOld(at); if (was != null) return was + (line - at); }
    return line;
  };
  const down = (line) => {
    for (let at = line; at <= line + FAR; at++) { const was = toOld(at); if (was != null) return was - (at - line); }
    return up(line);
  };
  return (line, lines) => { const first = up(line); return { line: first, lines: down(line + lines - 1) - first + 1 }; };
}

// Whether a region of aLines lines from line a lies, nine tenths of it or more, inside one of bLines lines from line b: a rewrite keeps a
// copy's extent, while a paste that grows an old copy reaches past it.
const WITHIN = 0.9;
const within = (a, aLines, b, bLines) => Math.min(a + aLines, b + bLines) - Math.max(a, b) >= WITHIN * aLines;

/**
 * The findings of findClones that the change made, out of those it only edited. Copies two files already shared before the change,
 * rewritten in both by the same edit, such as a change of type-hint style across a codebase, read as new because their windows are
 * new. A finding is left out when, placed in the old versions of its two files, each side spans nine tenths or more of its lines in old
 * lines, and lies within a copied region the two already shared. A copy that replaces another between the same files, from a different
 * place in the other, that grows an old one, or that the change inserted into both files, is still new. versions is what findClones was
 * given, its after files with `toOld`; a file the change added held nothing before.
 */
export function madeByChange(findings, { after = [], before = [], rest = [] }) {
  const old = new Map([...rest, ...before].map((f) => [f.file, f]));
  const touched = new Map(after.map((f) => [f.file, f]));
  const shared = new Map();
  const sharedBefore = (file, other) => {
    const key = `${file}\0${other}`;
    if (!shared.has(key)) shared.set(key, old.has(file) && old.has(other) && file !== other ? findClones({ after: [old.get(file)], rest: [old.get(other)] }) : []);
    return shared.get(key);
  };
  const kept = (span, lines) => span.lines >= WITHIN * lines;
  const wasThere = (c) => {
    const here = placeInOld(touched.get(c.file)?.toOld)(c.line, c.lines);
    const there = placeInOld(touched.get(c.other.file)?.toOld)(c.other.line, c.lines);
    if (!kept(here, c.lines) || !kept(there, c.lines)) return false;
    return sharedBefore(c.file, c.other.file).some((o) => within(here.line, here.lines, o.line, o.lines) && within(there.line, there.lines, o.other.line, o.lines));
  };
  return findings.filter((c) => !wasThere(c));
}

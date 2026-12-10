// quality/coverage-cobertura.mjs: Cobertura's coverage.xml, as coverage.py and coverlet write it, read as hits per line of each file
// it names, for the `uncovered-added-lines` check. lcov and what both formats share are in coverage-reports.mjs.

import fs from 'node:fs';
import path from 'node:path';
import { addHits, hitCount, repoPath } from './coverage-reports.mjs';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (s) => s.replace(/&(amp|lt|gt|quot|apos);/g, (_, e) => ENTITIES[e]);

// An attribute's value, or undefined. The name is found first and its closing quote after it, so an unclosed quote costs one pass over the
// text rather than one from each place the name appears, as a single pattern over both would.
function attr(attrs, name) {
  const open = new RegExp(`(?<!\\w)${name}="`).exec(attrs);
  const end = open ? attrs.indexOf('"', open.index + open[0].length) : -1;
  return end === -1 ? undefined : attrs.slice(open.index + open[0].length, end);
}

// A <line ...> tag's attributes. They hold no `<`, so a tag with no closing `>` is given up at the next `<`, not at the end of the text.
const LINE_TAG = /<line(?!\w)([^<>]*)>/g;

// The most <source> folders read from one report. Each is a place a class's file is looked for on disk, once per class.
const MAX_SOURCES = 32;

// A class's filename is relative to one of the report's sources. The first source under which the file exists is the one. Only a
// file `wanted` accepts is looked for, so a report naming many files costs no more disk reads than the change is large.
function coberturaFile({ root, roots, sources, wanted }, filename) {
  if (sources.length === 0 || path.isAbsolute(filename)) return repoPath(roots, filename);
  const candidates = sources.map((s) => repoPath(roots, path.join(path.isAbsolute(s) ? s : path.join(root, s), filename))).filter((f) => f && wanted(f));
  return candidates.find((f) => fs.existsSync(path.join(root, f))) ?? candidates[0] ?? null;
}

// Each <class ...>...</class> of a report as [attrs, body], read in one pass: a class with no closing tag before the next class is
// skipped, and the closing tag found once serves every class before it, so text of unclosed classes costs no more than its length.
function* classesOf(text) {
  let close = -1;
  for (let at = text.indexOf('<class'); at !== -1; at = text.indexOf('<class', at + 1)) {
    if (!/[\s>/]/.test(text[at + 6] ?? '')) continue;
    const tagEnd = text.indexOf('>', at);
    if (tagEnd === -1) return;
    if (close < tagEnd) close = text.indexOf('</class>', tagEnd);
    if (close === -1) return;
    const next = text.indexOf('<class', tagEnd);
    if (text[tagEnd - 1] === '/' || (next !== -1 && next < close)) continue;
    yield [text.slice(at + 6, tagEnd), text.slice(tagEnd + 1, close)];
  }
}

// Cobertura: <source> folders, then each <class filename="..."> with its <line number="..." hits="..."/>. `wanted` says which files of
// the repository the caller reads hits for; by default every one.
export function readCobertura(text, { root, roots, wanted = () => true }, hits) {
  const sources = [...text.matchAll(/<source>([^<]*)<\/source>/g)].slice(0, MAX_SOURCES).map((m) => unescape(m[1].trim())).filter(Boolean);
  for (const [attrs, body] of classesOf(text)) {
    const filename = attr(attrs, 'filename');
    const file = filename === undefined ? null : coberturaFile({ root, roots, sources, wanted }, unescape(filename));
    for (const [, line] of body.matchAll(LINE_TAG)) addHits(hits, file, Number(attr(line, 'number')), hitCount(attr(line, 'hits')));
  }
}

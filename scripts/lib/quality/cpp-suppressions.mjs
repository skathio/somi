// quality/cpp-suppressions.mjs: what switches a check off in C++, for suppressions.mjs: clang-tidy's NOLINT, NOLINTNEXTLINE and
// NOLINTBEGIN, and #pragma GCC or clang diagnostic ignored. One is reasoned when it names the check or warning and has a comment of 9 or
// more characters beside the directive: for NOLINT in the same comment, for a pragma on its line or ending on the line just above, as for
// C#'s. A name that covers every check (*, a glob, -Wall) names none. NOLINTEND and diagnostic push and pop switch nothing off.

import { REASON_LENGTH, commentAbove } from './reasons.mjs';

// clang-tidy reads its marker anywhere in a comment, so a comment that says why first and ends in NOLINT is one too.
const MARKER = /\bNOLINT(NEXTLINE|BEGIN|END)?\b(?:\(([^()]*)\))?/g;
const CHECK = /^[A-Za-z][\w.+/-]*$/;
const PRAGMA = /^\s*#\s*pragma\s+(?:GCC|clang)\s+diagnostic\s+ignored\b\s*(?:"-W([^"]*)")?/;
const WARNING = /^(?!(?:all|extra|everything)$)[a-z][\w+=-]*$/i;
// The strings and characters of a text are matched so a // in one opens no comment, and so is a digit separator, as in 1'000.
const COMMENT = /"(?:\\.|[^"\\\n])*"|[\da-f]'[\da-f](?!')|'(?:\\.|[^'\\\n])*'|\/\/[\s\S]*|\/\*[\s\S]*?(?:\*\/|$)/gi;
// The parser keeps the comment that ends a preprocessor line in the line's own text, so these are read as text, comments included.
const DIRECTIVES = new Set(['preproc_call', 'preproc_def', 'preproc_function_def']);

const isComment = (token) => token.startsWith('//') || token.startsWith('/*');
const names = (checks = '') => checks.split(',').every((c) => CHECK.test(c.trim()));
const reasonIn = (text) => text.replace(MARKER, ' ').replace(/^[\s/*:;,.–—-]+|(?<![\s/*])[\s/*]+$/g, '');
const explains = (text) => reasonIn(text).length >= REASON_LENGTH;
const newlines = (text) => text.split('\n').length - 1;

// The rows are counted on from the last marker and the reason is read once, so a comment of many markers costs what its length does.
function markersIn(text, { 0: comment, index }) {
  const markers = [...comment.matchAll(MARKER)].filter((m) => m[1] !== 'END');
  if (markers.length === 0) return [];
  const explained = explains(comment);
  let row = 0;
  let read = 0;
  return markers.map((m) => {
    const at = index + m.index;
    row += newlines(text.slice(read, at));
    read = at;
    return { row, reasoned: names(m[2]) && explained };
  });
}

/** The suppressions in a C++ comment, preprocessor line or line of code: [{ row, reasoned }], row counted from the text's first line. above gives the comment over it. */
export function suppressionsIn(text, above = () => '') {
  const comments = [...text.matchAll(COMMENT)].filter((m) => isComment(m[0]));
  const markers = comments.flatMap((c) => markersIn(text, c));
  const pragma = PRAGMA.exec(text.replace(COMMENT, (token) => (isComment(token) ? ' ' : token)).replace(/\\\r?\n/g, ' '));
  if (!pragma) return markers;
  const reasoned = WARNING.test(pragma[1] ?? '') && (comments.some((c) => explains(c[0])) || explains(above()));
  return [{ row: 0, reasoned }, ...markers];
}

/** The suppressions one node of a C++ tree holds itself, as suppressionsIn gives them. */
export function cppSuppressions(node) {
  const held = node.type === 'comment' ? !DIRECTIVES.has(node.parent?.type) : DIRECTIVES.has(node.type);
  return held ? suppressionsIn(node.text, () => commentAbove(node)) : [];
}

// quality/cpp-suppressions.mjs: what switches a check off in C++, for suppressions.mjs: Sonar's NOSONAR, clang-tidy's NOLINT,
// its NEXTLINE and BEGIN forms, and GCC or clang diagnostic ignored, as a #pragma or as the _Pragma operator. One is reasoned when it names
// the check or warning and has a comment of 9 or more characters beside the directive: for NOLINT in the same comment, for a pragma
// on its line or ending on the line just above, as for C#'s. A name that covers every check (*, a glob, -Wall) names none, and NOSONAR
// has no place for one, so it is never reasoned. NOLINTEND and diagnostic push and pop switch nothing off.

import { REASON_LENGTH, commentAbove, commentText } from './reasons.mjs';

// clang-tidy and Sonar read their marker anywhere in a comment, so a comment that says why first and ends in NOLINT is one too.
const MARKER = /\bNOLINT(NEXTLINE|BEGIN|END)?\b(?:\(([^()]*)\))?|NOSONAR/g;
const CHECK = /^[A-Za-z][\w.+/-]*$/;
const PRAGMA = /^\s*#\s*pragma\b/;
const IGNORED = /^\s*(?:GCC|clang)\s+diagnostic\s+ignored\b\s*(?:"-W([^"]*)")?/;
const WARNING = /^(?!(?:all|extra|everything)$)[a-z][\w+=-]*$/i;
// The strings and characters of a text are matched so a // in one opens no comment, and so is a digit separator, as in 1'000. An escaped
// quote opens none, so a line of them is read once and not from each.
const QUOTED = String.raw`(?<!\\)"(?:\\.|[^"\\\n])*"|[\da-fA-F]'[\da-fA-F](?!')|(?<!\\)'(?:\\.|[^'\\\n])*'`;
const COMMENT = new RegExp(String.raw`${QUOTED}|\/\/[\s\S]*|\/\*[\s\S]*?(?:\*\/|$)`, 'g');
// _Pragma and its string, which may be a raw one. No warning's name holds a parenthesis, so a raw string is read to its first.
const OPERATOR = String.raw`\b_Pragma\s*\(\s*(?:u8|[LuU])?(?:"(?<plain>(?:\\.|[^"\\])*)"|R"(?<mark>[^()\\\s"]{0,16})\((?<raw>[^()]*)\)\k<mark>")`;
const OPERATOR_HERE = new RegExp(OPERATOR, 'y');
const OPERATORS = new RegExp(`${OPERATOR}|${QUOTED}`, 'g');
// The parser keeps the comment that ends a preprocessor line in the line's own text, so these are read as text, comments included.
const DIRECTIVES = new Set(['preproc_call', 'preproc_def', 'preproc_function_def']);

const isComment = (token) => token.startsWith('//') || token.startsWith('/*');
const names = (checks = '') => checks.split(',').every((c) => CHECK.test(c.trim()));
const reasonIn = (text) => text.replace(MARKER, ' ').replace(/^[\s/*:;,.–—-]+|(?<![\s/*])[\s/*]+$/g, '');
const explains = (text) => reasonIn(text).length >= REASON_LENGTH;
const newlines = (text) => text.split('\n').length - 1;
// Both keep every character's place, so an index in the result is one in the text.
const blank = (text) => text.replace(/[^\r\n]/g, ' ');
const joined = (text) => text.replace(/\\(?=\r?\n)/g, ' ');

// The row of each index of a text, asked for in rising order: counted on from the last, so many cost what the text's length does.
function rowsOf(text) {
  let row = 0;
  let read = 0;
  return (at) => {
    row += newlines(text.slice(read, at));
    read = at;
    return row;
  };
}

const commentsOf = (text) => [...text.matchAll(COMMENT)].filter((m) => isComment(m[0]));

// The reason is read once, however many markers a comment holds.
function markersIn(text, { 0: comment, index }) {
  const markers = [...comment.matchAll(MARKER)].filter((m) => m[1] !== 'END');
  if (markers.length === 0) return [];
  const explained = explains(comment);
  const rowAt = rowsOf(text);
  return markers.map((m) => ({ row: rowAt(index + m.index), reasoned: names(m[2]) && explained }));
}

// What a pragma's text ignores: { named }, whether it names one warning, or null when it ignores nothing.
function ignoredBy(pragma) {
  const found = IGNORED.exec(pragma);
  return found && { named: WARNING.test(found[1] ?? '') };
}

const operatorIgnores = ({ groups }) => ignoredBy(groups.raw ?? groups.plain?.replace(/\\(["\\])/g, '$1') ?? '');

// The diagnostics a directive or line of code ignores, by #pragma or _Pragma: [{ row, named }].
function ignoredIn(code) {
  const directive = PRAGMA.exec(code);
  const pragma = directive && ignoredBy(code.slice(directive[0].length));
  const rowAt = rowsOf(code);
  const operators = [...code.matchAll(OPERATORS)].map((m) => ({ at: m.index, ignores: operatorIgnores(m) })).filter((o) => o.ignores);
  return [...(pragma ? [{ row: 0, ...pragma }] : []), ...operators.map((o) => ({ row: rowAt(o.at), ...o.ignores }))];
}

/** The suppressions in a C++ comment, preprocessor line or line of code: [{ row, reasoned }], row counted from the text's first line. above gives the comment over it. */
export function suppressionsIn(text, above = () => '') {
  const comments = commentsOf(text);
  const markers = comments.flatMap((c) => markersIn(text, c));
  const ignored = ignoredIn(joined(text.replace(COMMENT, (token) => (isComment(token) ? blank(token) : token))));
  if (ignored.length === 0) return markers;
  const explained = comments.some((c) => explains(c[0])) || explains(above());
  return [...ignored.map(({ row, named }) => ({ row, reasoned: named && explained })), ...markers];
}

// The nodes of a tree that can hold a suppression, in the order they are written.
function holdersIn(root) {
  const held = { comments: [], directives: [], operators: [] };
  const visit = (node) => {
    if (node.type === 'comment') held.comments.push(node);
    else if (DIRECTIVES.has(node.type)) held.directives.push(node);
    else if (node.childCount === 0 && node.text === '_Pragma') held.operators.push(node);
    for (const c of node.children) visit(c);
  };
  visit(root);
  return held;
}

// A function of a row that is worked out once for each, since one row can hold many operators.
function oncePerRow(read) {
  const answers = new Map();
  return (row) => {
    if (!answers.has(row)) answers.set(row, read(row));
    return answers.get(row);
  };
}

// Whether a comment on a row, or the run of them that ends on the row above it, gives a reason. The parser can put a comment inside the
// statement before it, so comments are found by row and not as siblings.
function reasonsByRow(comments) {
  const explained = new Set();
  const lastOn = new Map();
  for (const c of comments) {
    lastOn.set(c.endPosition.row, c);
    if (explains(c.text)) explained.add(c.startPosition.row).add(c.endPosition.row);
  }
  const above = oncePerRow((row) => {
    const last = lastOn.get(row - 1);
    return last !== undefined && explains(`${commentAbove(last)} ${commentText(last)}`);
  });
  return { beside: (row) => explained.has(row), above };
}

// A tree's text without its comments.
function codeOf(root, comments) {
  const text = root.text;
  const parts = [];
  let read = 0;
  for (const c of comments) {
    const start = c.startIndex - root.startIndex;
    parts.push(text.slice(read, start), blank(c.text));
    read = start + c.text.length;
  }
  return joined(parts.join('') + text.slice(read));
}

// The _Pragma operators in code. The tree says where one stands, and its string is read from the text, since the grammar does not know the
// operator and gives it another shape in a class, a parameter list and a function.
function operatorSuppressions(root, { comments, operators }) {
  if (operators.length === 0) return [];
  const code = codeOf(root, comments);
  const { beside, above } = reasonsByRow(comments);
  return operators.flatMap((node) => {
    OPERATOR_HERE.lastIndex = node.startIndex - root.startIndex;
    const found = OPERATOR_HERE.exec(code);
    const ignores = found && operatorIgnores(found);
    if (!ignores) return [];
    const { row } = node.startPosition;
    const rows = Array.from({ length: newlines(found[0]) + 1 }, (_, i) => row + i);
    return [{ row, reasoned: ignores.named && (above(row) || rows.some(beside)) }];
  });
}

// The nodes whose text holds the comments of a tree, each comment once.
const commented = ({ comments, directives }) => [...comments.filter((c) => !DIRECTIVES.has(c.parent?.type)), ...directives];

/** Where in a C++ file's text the markers stand that cppSuppressions reads, a NOLINTEND among them: a Set of indexes. */
export function markerPlaces(root) {
  return new Set(commented(holdersIn(root)).flatMap((node) => commentsOf(node.text)
    .flatMap((c) => [...c[0].matchAll(MARKER)].map((m) => node.startIndex + c.index + m.index))));
}

/** The suppressions in a C++ tree: [{ row, reasoned }], row counted from the file's first line. */
export function cppSuppressions(root) {
  const held = holdersIn(root);
  const read = commented(held).flatMap((node) => suppressionsIn(node.text, () => commentAbove(node))
    .map((s) => ({ ...s, row: node.startPosition.row + s.row })));
  return [...read, ...operatorSuppressions(root, held)];
}

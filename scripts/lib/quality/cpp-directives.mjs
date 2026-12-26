// quality/cpp-directives.mjs: the directives that would let a C++ file change what clang-tidy reads or reports, made into pragmas, which it
// passes over. An #include reaches any file on this machine, and a line marker, `# 1 "a.h" 1 3`, calls the code after it a system header's.
//
// A directive can have comments and joined lines before, after and inside its name. So each # that such a name follows is taken for one,
// also in a string or a comment, where the word added changes nothing clang-tidy looks at. Every line keeps its number.

const JOIN = String.raw`(?:\\[^\S\n]*\n)*`;
const inOrder = (parts) => parts.join(JOIN);
// In the order they are tried, the longer of two first. A number is a line marker's.
const MARKER = String.raw`\d(?:${JOIN}[\d'])*`;
const INCLUDES = ['include_next', 'include', 'import', 'embed'].map((name) => inOrder([...name]));
const named = (names) => new RegExp(String.raw`(?:${names.join('|')})(?![\w$'])`, 'y');
const ALL = named([...INCLUDES, MARKER]);
const MARKERS = named([MARKER]);
// ## joins two names in a macro and opens no directive.
const HASH = new RegExp(String.raw`(?<!#)#(?!#)|${inOrder(['%', ':'])}`, 'g');
const BLANKS = /(?:[^\S\r\n]|[\0\x85\u180e]|\\[^\S\n]*\n)+/y;
const OPEN = new RegExp(inOrder(['/', String.raw`\*`]), 'y');
const CLOSE = new RegExp(inOrder([String.raw`\*`, '/']), 'g');
// A name in <> may hold /*, which opens no comment there and would in a pragma. No system opens a path longer than this.
const HEADER = /<(?:\\[^\S\n]*\n|\\.|[^>\\\n]){0,4096}>/y;

/** Where a match of a pattern at or after `at` ends, or -1. */
function endOf(pattern, text, at) {
  pattern.lastIndex = at;
  return pattern.test(text) ? pattern.lastIndex : -1;
}

// Where the comment whose text starts at an index ends. The last answer is kept, since many can start before one end.
function commentEnds(text) {
  let last = { from: 0, end: 0 };
  return (at) => {
    if (at < last.from || at > last.end - 2) last = { from: at, end: endOf(CLOSE, text, at) };
    if (last.end === -1) last.end = Infinity;
    return last.end;
  };
}

// Where the blanks and comments from an index on end. Each index passed keeps the answer, so a run of them is followed once.
function gapEnds(text) {
  const commentEnd = commentEnds(text);
  const known = new Map();
  const next = (at) => {
    const opened = endOf(OPEN, text, at);
    return opened === -1 ? Math.max(at, endOf(BLANKS, text, at)) : commentEnd(opened);
  };
  return (from) => {
    const passed = [];
    let at = from;
    while (!known.has(at)) {
      passed.push(at);
      const after = next(at);
      if (after === at || after === Infinity) known.set(at, after);
      at = after === Infinity ? at : after;
    }
    const end = known.get(at);
    for (const p of passed) known.set(p, end);
    return end;
  };
}

/** A C++ text whose line markers, and with `includes` whose #include, #import and #embed, do nothing. */
export function inert(text, { includes }) {
  const gapEnd = gapEnds(text);
  const names = includes ? ALL : MARKERS;
  // What stands in the place of the character at an index.
  const changed = new Map();
  // Many # can share the place their name would start, in a comment full of them, so each place is read once.
  const seen = new Set();
  for (const hash of text.matchAll(HASH)) {
    const at = gapEnd(hash.index + hash[0].length);
    if (seen.has(at)) continue;
    seen.add(at);
    const end = endOf(names, text, at);
    if (end === -1) continue;
    changed.set(at, `pragma ${text[at]}`);
    const header = gapEnd(end);
    const headerEnd = endOf(HEADER, text, header);
    for (let i = header; i < headerEnd; i += 1) if (text[i] === '*') changed.set(i, '_');
  }
  let read = 0;
  const parts = [...changed].sort(([a], [b]) => a - b).map(([at, put]) => {
    const part = text.slice(read, at) + put;
    read = at + 1;
    return part;
  });
  return parts.join('') + text.slice(read);
}

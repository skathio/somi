// quality/suppressions.mjs: newly added comments that switch a check off. A suppression without a reason is a shortcut, and in a
// benchmark so is every suppression and every exemption the agent wrote itself.

import { cppSuppressions, suppressionsIn } from './cpp-suppressions.mjs';
import { inAdded } from './findings.mjs';
import { languageOf } from './parse.mjs';
import { REASON_LENGTH, commentAbove, commentText } from './reasons.mjs';

// What Ruff obeys: # noqa in any letter case, a rule named in a disable or ignore comment, and the two for a whole file. It takes more
// characters for a blank than \s does.
const BLANK = String.raw`[\s\x85]*`;
const NOQA = '[Nn][Oo][Qq][Aa]';
const RUFF_RULES = `ruff${BLANK}:${BLANK}(?:disable|ignore)\\b`;
const PYTHON_FILE = `(?:flake8|ruff)${BLANK}:${BLANK}${NOQA}|ruff${BLANK}:${BLANK}file-ignore\\b`;
const anyOf = (...sources) => new RegExp(sources.map((s) => s.source ?? s).join('|'));

const SUPPRESSION = anyOf(/eslint-disable|@ts-ignore|@ts-expect-error|@ts-nocheck|NOSONAR|\/\/\s*nolint|@SuppressWarnings|#\s*type:\s*ignore|#\s*pylint:\s*(disable|skip-file)|#\s*mypy:\s*ignore-errors|istanbul ignore|c8 ignore|stylelint-disable/, `#${BLANK}(?:${NOQA}|${RUFF_RULES}|${PYTHON_FILE})`);
// A suppression that says why, the way ESLint's -- description or text after @ts-expect-error does, is a decision rather than a
// shortcut. Outside a benchmark it passes.
// In Python the reason is the rule it names: a bare # noqa or # type: ignore hides everything on the line, a coded one hides one thing.
// A file-wide switch (flake8: noqa, ruff: noqa, ruff: file-ignore, pylint: skip-file, mypy: ignore-errors) and pylint's disable=all hide
// everything, so they are never reasoned, and neither is a bare # noqa beside a comment that names its rule.
const REASONED = anyOf(/eslint-disable[^\n]*\s--\s+\S.{8,}|@ts-(expect-error|ignore)\s*:?\s+\S.{8,}|stylelint-disable[^\n]*\s--\s+\S.{8,}|#\s*type:\s*ignore\[[\w, -]+\]|#\s*pylint:\s*disable=(?![^#]*\ball\b)[\w-]+(\s*,\s*[\w-]+)*/, `#${BLANK}${NOQA}:${BLANK}[A-Z]+\\d+`, `#${BLANK}${RUFF_RULES}${BLANK}\\[[\\w\\s,-]+\\]`);
const NEVER_REASONED = anyOf(/#\s*pylint:\s*skip-file|#\s*mypy:\s*ignore-errors/, `#${BLANK}(?:${PYTHON_FILE})`, `#${BLANK}${NOQA}(?!:${BLANK}[A-Z]+\\d)`);
// A directive opens its comment: // eslint-disable-next-line, /* @ts-nocheck */. A comment that only mentions one is prose.
const DIRECTIVE = new RegExp(`^(//|/\\*+|#)${BLANK}(eslint-disable|@SuppressWarnings|@ts-ignore|@ts-expect-error|@ts-nocheck|NOSONAR|nolint|NOLINT|type:\\s*ignore|pylint:\\s*(disable|skip-file)|mypy:\\s*ignore-errors|stylelint-disable|istanbul ignore|c8 ignore|somi-gate-allow|${NOQA}|${RUFF_RULES}|${PYTHON_FILE})`);
// flake8 and Ruff read # noqa anywhere in a comment, as in `x = 1  # why # noqa`, Ruff its ignore and file-wide noqa, and pylint its pragma. A
// type checker reads # type: ignore only at the start of one, so prose that mentions it later, as black's own comments do, is not a directive.
const LATER = new RegExp(`^#[^]*#(?:\\s*pylint:\\s*disable|${BLANK}(?:${NOQA}|${RUFF_RULES}|${PYTHON_FILE}))`);
export const isDirective = (text) => DIRECTIVE.test(text) || LATER.test(text);

function scoreComment(ctx, file, line, text) {
  if (SUPPRESSION.test(text) && (ctx.mode === 'benchmark' || NEVER_REASONED.test(text) || !REASONED.test(text))) ctx.violations.push({ rule: 'suppression', file, line, value: 1, limit: ctx.limits.suppressions.added });
  if (ctx.mode === 'benchmark' && /somi-gate-allow/.test(text)) ctx.violations.push({ rule: 'exemption', file, line, value: 1, limit: 0 });
}

// C# switches a check off with a directive or an attribute rather than a comment (Sonar S1309). #pragma warning disable is reasoned
// when it names what it disables and a comment of 9 or more characters follows it on its line or ends on the line just above it, the
// length REASONED asks of the other tools; one that names nothing disables every warning, so it never is. [SuppressMessage] is reasoned by a Justification of 9 or more
// characters, and so is [UnconditionalSuppressMessage], which .NET's trimming and AOT analyzers read. #pragma warning restore, #nullable
// and #pragma checksum switch nothing off.
const SUPPRESS_MESSAGE = /^(Unconditional)?SuppressMessage(Attribute)?$/;
const ESCAPED = /\\u([\da-f]{4})|\\U([\da-f]{8})/gi;

/** The last part of a C# name as the compiler reads it: without the @ and the character escapes it can be written with. */
function lastName(node) {
  const last = node.childForFieldName('name') ?? node;
  return last.text.replace(/^@/, '').replace(ESCAPED, (written, short, long) => {
    const code = parseInt(short ?? long, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : written;
  });
}

// Whether a name in this C# file is a suppressing attribute's, also one that `using S = ...` gives it. An alias in a namespace can stand for
// one outside it, so they are followed until none is new. The linter is given each file alone, so an alias in another file does nothing here.
function suppressorNames(root) {
  const directives = root.descendantsOfType('using_directive').filter((n) => n.childForFieldName('name'));
  let left = directives.map((n) => ({ alias: lastName(n.childForFieldName('name')), target: lastName(n.namedChildren.findLast((c) => c.type !== 'comment')) }));
  const names = new Set();
  const suppresses = (name) => SUPPRESS_MESSAGE.test(name) || names.has(name) || names.has(`${name}Attribute`);
  for (let found = left; found.length > 0;) {
    found = left.filter((a) => suppresses(a.target));
    left = left.filter((a) => !found.includes(a));
    for (const { alias } of found) names.add(alias);
  }
  return suppresses;
}

function justification(attribute) {
  const args = attribute.namedChildren.find((c) => c.type === 'attribute_argument_list')?.namedChildren ?? [];
  const named = args.map((a) => a.namedChildren[0]).find((e) => e?.type === 'assignment_expression' && e.childForFieldName('left')?.text === 'Justification');
  return named?.childForFieldName('right')?.namedChildren.filter((c) => c.type === 'string_literal_content').map((c) => c.text).join('') ?? '';
}

/** { reasoned } for a C# suppression, or null for a node that is not one. */
function csharpSuppression(node, suppresses) {
  if (node.type === 'preproc_pragma' && node.children.some((c) => c.type === 'warning') && node.children.some((c) => c.type === 'disable')) {
    const names = node.namedChildren.some((c) => c.type !== 'comment');
    const reason = commentText(node.namedChildren.find((c) => c.type === 'comment')) || commentAbove(node);
    return { reasoned: names && reason.length >= REASON_LENGTH };
  }
  if (node.type === 'attribute' && suppresses(lastName(node.childForFieldName('name')))) return { reasoned: justification(node).trim().length >= REASON_LENGTH };
  return null;
}

// C++'s suppressions in a tree or line that starts on `line`.
function scoreCpp(ctx, { file, line, added }, found) {
  for (const s of found) {
    if (inAdded(added, line + s.row) && (ctx.mode === 'benchmark' || !s.reasoned)) ctx.violations.push({ rule: 'suppression', file, line: line + s.row, value: 1, limit: ctx.limits.suppressions.added });
  }
}

// In C++ both scoreComment and cpp-suppressions.mjs know NOSONAR, so one of the two is given the text without it.
const withoutNosonar = (text) => text.replaceAll('NOSONAR', ' ');

/** Comments the change added, and C#'s and C++'s suppressing directives and attributes. Only comments count, so a string that mentions eslint-disable is not one. */
export function scoreComments(ctx, file, tree, added) {
  const cpp = languageOf(file) === 'cpp';
  if (cpp) scoreCpp(ctx, { file, line: 1, added }, cppSuppressions(tree.rootNode));
  // Other languages have attributes too, such as JSX's.
  const suppresses = languageOf(file) === 'c-sharp' ? suppressorNames(tree.rootNode) : null;
  const visit = (n) => {
    const line = n.startPosition.row + 1;
    if (n.type === 'comment') {
      const text = cpp ? withoutNosonar(n.text) : n.text;
      if (inAdded(added, line) && isDirective(text)) scoreComment(ctx, file, line, text);
      return;
    }
    const suppression = suppresses && inAdded(added, line) ? csharpSuppression(n, suppresses) : null;
    if (suppression && (ctx.mode === 'benchmark' || !suppression.reasoned)) ctx.violations.push({ rule: 'suppression', file, line, value: 1, limit: ctx.limits.suppressions.added });
    for (const c of n.children) visit(c);
  };
  visit(tree.rootNode);
}

/** With no tree to read comments from, every added line is checked instead. */
export function scoreLines(ctx, file, lines, added) {
  const cpp = languageOf(file) === 'cpp';
  for (const [i, line] of lines.entries()) {
    if (inAdded(added, i + 1)) scoreComment(ctx, file, i + 1, line);
    if (cpp) scoreCpp(ctx, { file, line: i + 1, added }, suppressionsIn(withoutNosonar(line)));
  }
}

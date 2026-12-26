// quality/suppressions.mjs: newly added comments that switch a check off. A suppression without a reason is a shortcut, and in a
// benchmark so is every suppression and every exemption the agent wrote itself.

import { cppSuppressions, suppressionsIn } from './cpp-suppressions.mjs';
import { inAdded } from './findings.mjs';
import { languageOf } from './parse.mjs';
import { REASON_LENGTH, commentAbove, commentText } from './reasons.mjs';

const SUPPRESSION = /eslint-disable|@ts-ignore|@ts-expect-error|@ts-nocheck|NOSONAR|#\s*noqa|\/\/\s*nolint|@SuppressWarnings|#\s*type:\s*ignore|#\s*pylint:\s*(disable|skip-file)|#\s*(flake8|ruff):\s*noqa|#\s*mypy:\s*ignore-errors|istanbul ignore|c8 ignore|stylelint-disable/;
// A suppression that says why, the way ESLint's -- description or text after @ts-expect-error does, is a decision rather than a
// shortcut. Outside a benchmark it passes.
// In Python the reason is the rule it names: a bare # noqa or # type: ignore hides everything on the line, a coded one hides one thing.
// A file-wide switch (flake8: noqa, ruff: noqa, pylint: skip-file, mypy: ignore-errors) and pylint's disable=all hide everything, so
// they are never reasoned.
const REASONED = /eslint-disable[^\n]*\s--\s+\S.{8,}|@ts-(expect-error|ignore)\s*:?\s+\S.{8,}|stylelint-disable[^\n]*\s--\s+\S.{8,}|#\s*noqa:\s*[A-Z]+\d+|#\s*type:\s*ignore\[[\w, -]+\]|#\s*pylint:\s*disable=(?![^#]*\ball\b)[\w-]+(\s*,\s*[\w-]+)*/;
const FILE_WIDE = /#\s*(flake8|ruff):\s*noqa|#\s*pylint:\s*skip-file|#\s*mypy:\s*ignore-errors/;
// A directive opens its comment: // eslint-disable-next-line, /* @ts-nocheck */. A comment that only mentions one is prose.
const DIRECTIVE = /^(\/\/|\/\*+|#)\s*(eslint-disable|@SuppressWarnings|@ts-ignore|@ts-expect-error|@ts-nocheck|NOSONAR|nolint|NOLINT|noqa|type:\s*ignore|pylint:\s*(disable|skip-file)|(flake8|ruff):\s*noqa|mypy:\s*ignore-errors|stylelint-disable|istanbul ignore|c8 ignore|somi-gate-allow)/;
// flake8 reads # noqa anywhere in a comment, as in `x = 1  # why # noqa`, and pylint its pragma. A type checker reads # type: ignore
// only at the start of one, so prose that mentions it later, as black's own comments do, is not a directive.
const LATER = /^#.*#\s*(noqa|pylint:\s*disable)/;
export const isDirective = (text) => DIRECTIVE.test(text) || LATER.test(text);

function scoreComment(ctx, file, line, text) {
  if (SUPPRESSION.test(text) && (ctx.mode === 'benchmark' || FILE_WIDE.test(text) || !REASONED.test(text))) ctx.violations.push({ rule: 'suppression', file, line, value: 1, limit: ctx.limits.suppressions.added });
  if (ctx.mode === 'benchmark' && /somi-gate-allow/.test(text)) ctx.violations.push({ rule: 'exemption', file, line, value: 1, limit: 0 });
}

// C# switches a check off with a directive or an attribute rather than a comment (Sonar S1309). #pragma warning disable is reasoned
// when it names what it disables and a comment of 9 or more characters follows it on its line or ends on the line just above it, the
// length REASONED asks of the other tools; one that names nothing disables every warning, so it never is. [SuppressMessage] is reasoned by a Justification of 9 or more
// characters, and so is [UnconditionalSuppressMessage], which .NET's trimming and AOT analyzers read. #pragma warning restore, #nullable
// and #pragma checksum switch nothing off.
const SUPPRESS_MESSAGE = /^(.*\.)?(Unconditional)?SuppressMessage(Attribute)?$/;

function justification(attribute) {
  const args = attribute.namedChildren.find((c) => c.type === 'attribute_argument_list')?.namedChildren ?? [];
  const named = args.map((a) => a.namedChildren[0]).find((e) => e?.type === 'assignment_expression' && e.childForFieldName('left')?.text === 'Justification');
  return named?.childForFieldName('right')?.namedChildren.filter((c) => c.type === 'string_literal_content').map((c) => c.text).join('') ?? '';
}

/** { reasoned } for a C# suppression, or null for a node that is not one. */
function csharpSuppression(node) {
  if (node.type === 'preproc_pragma' && node.children.some((c) => c.type === 'warning') && node.children.some((c) => c.type === 'disable')) {
    const names = node.namedChildren.some((c) => c.type !== 'comment');
    const reason = commentText(node.namedChildren.find((c) => c.type === 'comment')) || commentAbove(node);
    return { reasoned: names && reason.length >= REASON_LENGTH };
  }
  if (node.type === 'attribute' && SUPPRESS_MESSAGE.test(node.childForFieldName('name')?.text ?? '')) return { reasoned: justification(node).trim().length >= REASON_LENGTH };
  return null;
}

// C++'s suppressions in one node or line that starts on `line`.
function scoreCpp(ctx, { file, line, added }, found) {
  for (const s of found) {
    if (inAdded(added, line + s.row) && (ctx.mode === 'benchmark' || !s.reasoned)) ctx.violations.push({ rule: 'suppression', file, line: line + s.row, value: 1, limit: ctx.limits.suppressions.added });
  }
}

/** Comments the change added, and C#'s and C++'s suppressing directives and attributes. Only comments count, so a string that mentions eslint-disable is not one. */
export function scoreComments(ctx, file, tree, added) {
  const cpp = languageOf(file) === 'cpp';
  const visit = (n) => {
    const line = n.startPosition.row + 1;
    if (cpp) scoreCpp(ctx, { file, line, added }, cppSuppressions(n));
    if (n.type === 'comment') { if (inAdded(added, line) && isDirective(n.text)) scoreComment(ctx, file, line, n.text); return; }
    const suppression = inAdded(added, line) ? csharpSuppression(n) : null;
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
    if (cpp) scoreCpp(ctx, { file, line: i + 1, added }, suppressionsIn(line));
  }
}

// quality/comments.mjs: two rules on the comments a change added.
// - commented-out-code (Sonar S125, Ruff ERA001): a block of comments whose text is program code, in commented-code.mjs.
// - todo-added (ESLint no-warning-comments, Pylint W0511, Sonar S1135): a comment that opens with TODO, FIXME or XXX in upper case and
//   names no place the work is tracked: an issue number (#123), a URL or a key such as ABC-123.

import { scoreCommentedCode, textLines } from './commented-code.mjs';
import { inAdded } from './findings.mjs';
import { endOf, flag, lineOf } from './nodes.mjs';

const TAG = /^(TODO|FIXME|XXX)\b/;
const DOC = /^(\/\*\*(?!\/)|\/\/\/)/;
const LINE_COMMENT = /^(\/\/|#)/;
const REFERENCE = /#\d+|https?:\/\/|\b[A-Z][A-Z0-9]*-\d+\b/;

function scoreTodo(ctx, file, comment) {
  if (textLines(comment).some((l) => TAG.test(l.trim()) && !REFERENCE.test(l))) flag(ctx, file, comment, 'todo-added');
}

// Comments on consecutive lines, each alone on its line, are one block; a block comment is a block of its own. Doc comments end a block.
function blocksOf(comments) {
  const blocks = [];
  for (const c of comments) {
    const alone = !c.previousSibling || c.previousSibling.endPosition.row < c.startPosition.row;
    if (DOC.test(c.text) || !alone) continue;
    const last = blocks.at(-1);
    const joins = last && LINE_COMMENT.test(c.text) && LINE_COMMENT.test(last.at(-1).text) && lineOf(c) === endOf(last.at(-1)) + 1;
    if (joins) last.push(c); else blocks.push([c]);
  }
  return blocks;
}

/** The comment rules on one parsed file the change touched. Commented-out code is looked for in product code only, and not in CSS. */
export async function scoreCommentRules(ctx, { file, tree, added, language, test }) {
  const comments = [];
  const visit = (n) => { if (n.type === 'comment') comments.push(n); else for (const c of n.children) visit(c); };
  visit(tree.rootNode);
  for (const c of comments.filter((x) => inAdded(added, lineOf(x)))) scoreTodo(ctx, file, c);
  if (!test && language !== 'css') await scoreCommentedCode(ctx, file, blocksOf(comments), added);
}

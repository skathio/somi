// quality/comments.mjs: commented-out-code (Sonar S125, Ruff ERA001) on the comments a change added: a block of comments whose text is
// program code, judged in commented-code.mjs. This file groups the comments into blocks.

import { scoreCommentedCode } from './commented-code.mjs';
import { endOf, lineOf } from './nodes.mjs';

const DOC = /^(\/\*\*(?!\/)|\/\/\/)/;
// Doxygen's other two ways to open a doc comment, in C++.
const DOXYGEN = /^(\/\*!|\/\/!)/;
const LINE_COMMENT = /^(\/\/|#)/;

// Comments on consecutive lines, each alone on its line, are one block; a block comment is a block of its own. Doc comments end a block.
function blocksOf(comments, isDoc) {
  const blocks = [];
  for (const c of comments) {
    const alone = !c.previousSibling || c.previousSibling.endPosition.row < c.startPosition.row;
    if (isDoc(c) || !alone) continue;
    const last = blocks.at(-1);
    const joins = last && LINE_COMMENT.test(c.text) && LINE_COMMENT.test(last.at(-1).text) && lineOf(c) === endOf(last.at(-1)) + 1;
    if (joins) last.push(c); else blocks.push([c]);
  }
  return blocks;
}

/** commented-out-code on one parsed file the change touched, in product code only, and not in CSS. */
export async function scoreCommentRules(ctx, { file, tree, added, language, test }) {
  if (test || language === 'css') return;
  const comments = [];
  const isDoc = (c) => DOC.test(c.text) || (language === 'cpp' && DOXYGEN.test(c.text));
  const visit = (n) => { if (n.type === 'comment') comments.push(n); else for (const c of n.children) visit(c); };
  visit(tree.rootNode);
  await scoreCommentedCode(ctx, file, blocksOf(comments, isDoc), added);
}

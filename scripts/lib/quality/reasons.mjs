// quality/reasons.mjs: the reason a comment gives for switching a check off, which suppressions.mjs reads in C# and cpp-suppressions.mjs
// in C++.

/** The fewest characters of a reason. */
export const REASON_LENGTH = 9;

/** A comment's text without its delimiters. The closing run of stars is matched from its first star only, so a comment of many stars is read once. */
export const commentText = (node) => node?.text.replace(/^\/\/+|^\/\*+|(?<!\*)\*+\/$/g, '').trim() ?? '';

/** The run of comments that ends on the line just above a node, read as one text: a reason written over several lines before a pragma. */
export function commentAbove(node) {
  const texts = [];
  let row = node.startPosition.row;
  for (let c = node.previousSibling; c?.type === 'comment' && c.endPosition.row === row - 1; c = c.previousSibling) {
    texts.unshift(commentText(c));
    row = c.startPosition.row;
  }
  return texts.join(' ');
}

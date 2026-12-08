// quality/trivial-comment.mjs: trivial-comment, in JavaScript, TypeScript, Python and C#: a comment directly above a function the change
// added that only repeats the function's name. It is Steidl, Hummel and Juergens' coherence coefficient (2013): the share of the
// comment's words within Levenshtein distance 1 of a word of the name, split on camel case and underscores. Above 0.5 they found a
// comment trivial, as it says nothing the name does not; the gate reads it in percent, as quality.comments.trivial_percent. A blank line between them, or a directive such as an exemption, is not such
// a comment. A Python docstring is a string, not a comment, so it is not read.

import { inAdded, report } from './findings.mjs';
import { endOf, lineOf } from './nodes.mjs';
import { isDirective } from './suppressions.mjs';

const ANONYMOUS = /^<(anonymous|added):/;

const wordsOf = (text) => (text.replace(/@\w+/g, ' ').match(/[\p{L}\p{N}]+/gu) ?? []).map((w) => w.toLowerCase());
const nameWords = (name) => wordsOf(name.replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2').replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, '$1 $2').replace(/_/g, ' '));

/** Whether two words are at most one insertion, deletion or substitution apart. */
function withinOne(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

/** The share of a comment's words that are within distance 1 of a word of the name, or 0 for a comment with no words. */
function coherence(comment, name) {
  const words = wordsOf(comment);
  const own = nameWords(name);
  return words.length === 0 ? 0 : words.filter((w) => own.some((n) => withinOne(w, n))).length / words.length;
}

// The comments alone on their lines, by the line each ends on. One after code on its line belongs to that code.
function commentsByEnd(tree) {
  const byEnd = new Map();
  const visit = (n) => {
    if (n.type !== 'comment') { for (const c of n.children) visit(c); return; }
    const alone = !n.previousSibling || n.previousSibling.endPosition.row < n.startPosition.row;
    if (alone && !isDirective(n.text)) byEnd.set(endOf(n), n);
  };
  visit(tree.rootNode);
  return byEnd;
}

// The block of comments that ends on the line just above `line`, read top to bottom.
function commentAbove(byEnd, line) {
  const block = [];
  for (let c = byEnd.get(line - 1); c; c = byEnd.get(lineOf(c) - 1)) block.unshift(c.text);
  return block.join('\n');
}

/** trivial-comment on one code file the change touched: { file, tree, added, units }. */
export function scoreTrivialComments(ctx, { file, tree, added, units = [] }) {
  const fresh = units.filter((u) => !ANONYMOUS.test(u.name) && inAdded(added, u.start));
  if (fresh.length === 0) return;
  const byEnd = commentsByEnd(tree);
  const limit = ctx.limits.comments.trivial_percent;
  for (const unit of fresh) {
    const comment = commentAbove(byEnd, unit.start);
    const value = comment ? coherence(comment, unit.name) * 100 : 0;
    if (value > limit) report(ctx, { rule: 'trivial-comment', file, line: unit.start - 1, name: unit.name, value: Math.round(value), limit });
  }
}

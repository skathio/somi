// quality/copy-windows.mjs: the windows of six code lines inside functions that short-copies.mjs compares, each keyed by its exact
// text with the indentation left out, and kept only when it holds a floor of tokens.

import crypto from 'node:crypto';
import { SCOPES, descendants } from './nodes.mjs';

const LINES = 6;
const TOKENS = 50;

const outermost = (node) => { for (let p = node.parent; p; p = p.parent) if (SCOPES.has(p.type)) return false; return true; };
const tokenCount = (text) => (text.match(/[\w$]+|[^\s\w$]/g) ?? []).length;
const keyOf = (text) => crypto.createHash('sha1').update(text).digest('base64').slice(0, 16);

/** Every window of six code lines in a function body, its first line, the header, left out: [{ key, line, end }]. */
export function windowsOf(tree, lines) {
  const out = [];
  for (const fn of descendants(tree.rootNode, SCOPES).filter(outermost)) {
    const body = [];
    for (let row = fn.startPosition.row + 1; row <= fn.endPosition.row; row++) {
      const text = (lines[row] ?? '').trim();
      // A line of brackets alone is how a body closes, not code that can be copied.
      if (/[\w$]/.test(text)) body.push({ line: row + 1, text });
    }
    for (let i = 0; i + LINES <= body.length; i++) {
      const text = body.slice(i, i + LINES).map((l) => l.text).join('\n');
      if (tokenCount(text) >= TOKENS) out.push({ key: keyOf(text), line: body[i].line, end: body[i + LINES - 1].line });
    }
  }
  return out;
}

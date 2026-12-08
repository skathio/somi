// quality/sibling-names.mjs: numbered-sibling-name (Clean Code CH2-3: make meaningful distinctions), in JavaScript, TypeScript, Python
// and C# product code. A name the change declared that is another name of the same scope with a digit, New, Copy or Tmp after it, such
// as user2 beside user; and parameters of one function that differ only by a trailing digit, such as list1 and list2. A plural, or a
// numbered name with no unnumbered one beside it, is not one.

import { declaredIn, scopesOf } from './bindings.mjs';
import { inAdded } from './findings.mjs';
import { flag, lineOf } from './nodes.mjs';

const SIBLING = /^(.*[A-Za-z_])(\d+|New|Copy|Tmp)$/;
const stem = (name) => SIBLING.exec(name)?.[1] ?? null;
const digitStem = (name) => (/\d$/.test(name) ? stem(name) : null);

// The parameters that share a stem with an earlier parameter once their trailing digits are taken off: list2 after list1.
function numberedParams(params) {
  const stems = params.map((p) => digitStem(p.node.text));
  return params.filter((p, i) => stems[i] && stems.indexOf(stems[i]) < i);
}

/** numbered-sibling-name on one file the change touched: { file, tree, added, test }. */
export function scoreSiblingNames(ctx, { file, tree, added, test }) {
  if (test) return;
  for (const scope of scopesOf(tree)) {
    const names = declaredIn(scope);
    const all = new Set(names.map((d) => d.node.text));
    const numbered = new Set(numberedParams(names.filter((d) => d.param)).map((d) => d.node));
    for (const { node } of names) {
      const found = all.has(stem(node.text)) || numbered.has(node);
      if (found && inAdded(added, lineOf(node))) flag(ctx, file, node, 'numbered-sibling-name');
    }
  }
}

// quality/css-blocks.mjs: four stylesheet mistakes in what a change added, each Stylelint's and Sonar's rule of the same intent:
// - css-duplicate-property (declaration-block-no-duplicate-properties, S4656): one property set twice in a block, so the first does
//   nothing. A custom property is left alone, and so is a different value straight after the first, the way a fallback is written.
// - css-duplicate-selector (no-duplicate-selectors, S4666): a selector repeated among the rule sets of one parent, whitespace aside. A
//   rule set that only sets custom properties is left out.
// - css-empty-block (block-no-empty, S4658): a block with nothing in it. A comment inside is content, as Stylelint counts it.
// - css-shorthand-override (declaration-block-no-shorthand-property-overrides, S4657): a shorthand after one of its longhands in the
//   same block, which undoes the longhand.

import { inAdded, report } from './findings.mjs';
import { descendants, lineOf } from './nodes.mjs';

// `border` does not reset `border-radius`, `border-collapse` or `border-spacing`: they share its prefix but are not its longhands, and
// a rounded box with its border set after was every fire on the calibration projects' stylesheets.
const SHORTHANDS = Object.freeze({ margin: /^margin-/, padding: /^padding-/, border: /^border-(?!(.*-)?radius$|collapse$|spacing$)/, background: /^background-/, font: /^(font-|line-height$)/ });

const flagAt = (ctx, { file, node, rule, name }) => report(ctx, { rule, file, line: lineOf(node), ...(name ? { name } : {}), value: 1, limit: 0 });
const valueOf = (d) => d.namedChildren.filter((c) => c.type !== 'property_name').map((c) => c.text).join(' ');
const nameOf = (d) => d.namedChildren.find((c) => c.type === 'property_name')?.text.toLowerCase() ?? '';

function scoreDeclarations(ctx, { file, block, added }) {
  const declarations = block.namedChildren.filter((c) => c.type === 'declaration');
  const seen = new Map();
  declarations.forEach((d, i) => {
    const name = nameOf(d);
    const before = i > 0 ? declarations[i - 1] : null;
    const fresh = inAdded(added, lineOf(d));
    const fallback = before && seen.get(name) === before && valueOf(before) !== valueOf(d);
    if (fresh && !name.startsWith('--') && seen.has(name) && !fallback) flagAt(ctx, { file, node: d, rule: 'css-duplicate-property', name });
    const longhand = SHORTHANDS[name] && declarations.slice(0, i).find((x) => SHORTHANDS[name].test(nameOf(x)));
    if (fresh && longhand) flagAt(ctx, { file, node: d, rule: 'css-shorthand-override', name });
    seen.set(name, d);
  });
}

// A block that only sets custom properties is a group of variables, and a stylesheet commonly splits `:root`'s into several: repeating
// its selector loses nothing.
const onlyVariables = (rule) => {
  const declarations = rule.namedChildren.find((c) => c.type === 'block')?.namedChildren.filter((c) => c.type === 'declaration') ?? [];
  return declarations.length > 0 && declarations.every((d) => nameOf(d).startsWith('--'));
};

function scoreSelectors(ctx, { file, parent, added }) {
  const seen = new Set();
  for (const rule of parent.namedChildren.filter((c) => c.type === 'rule_set' && !onlyVariables(c))) {
    const selectors = rule.namedChildren.find((c) => c.type === 'selectors');
    // Spaces are made one first, so each combinator has at most one on either side and a long run of them is read once.
    const key = selectors?.text.replace(/\s+/g, ' ').replace(/ ?([>+~,]) ?/g, '$1').trim();
    if (key && seen.has(key) && inAdded(added, lineOf(rule))) flagAt(ctx, { file, node: rule, rule: 'css-duplicate-selector', name: key });
    if (key) seen.add(key);
  }
}

/** The four rules on one stylesheet the change touched. */
export function scoreCssBlocks(ctx, file, tree, added) {
  scoreSelectors(ctx, { file, parent: tree.rootNode, added });
  for (const block of descendants(tree.rootNode, new Set(['block']))) {
    if (block.namedChildCount === 0 && inAdded(added, lineOf(block))) flagAt(ctx, { file, node: block, rule: 'css-empty-block' });
    scoreDeclarations(ctx, { file, block, added });
    scoreSelectors(ctx, { file, parent: block, added });
  }
}

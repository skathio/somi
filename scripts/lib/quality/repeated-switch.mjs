// quality/repeated-switch.mjs: repeated-type-switch (OCP-7; Clean Code G23 and CH3-6): the same type switch in more than one
// function of a file, so a new kind has to be added in each of them. A type switch is what type-switch.mjs measures, with at least two
// branches that test a type. Two are the same when they test the same types (instanceof, isinstance, a C# type pattern) or, when they
// name no type, branch on the same discriminant: s.kind and shape.kind are both `.kind`. JavaScript, TypeScript, Python and C#. A
// switch is reported when the change wrote its first line and another function of the file holds the same one. It fails a change, by its
// calibration (findings.mjs).

import { inAdded, report } from './findings.mjs';
import { SCOPES, descendants, field, lineOf } from './nodes.mjs';
import { nextInChain, typeBranches } from './type-switch.mjs';

const CANDIDATES = new Set(['switch_statement', 'switch_expression', 'match_statement', 'if_statement']);
// Each pattern can match a run of spaces one way only, so a long run costs one pass: isinstance's list of types is names and commas
// with spaces only between them, and its closing parentheses are tried once after the spaces that follow it.
export const TYPE_NAMES = [/\binstanceof\s+([\w$.]+)/g, /\bisinstance\(\s*[\w.]+\s*,\s*(?:\(\s*)?([\w.,]+(?:\s+[\w.,]+)*)\s*(?:\)\s*)?\)/g, /\bis\s+([A-Z]\w*)/g, /typeof\(\s*(\w+)\s*\)/g];
// A match starts only at the start of a name, so a long name is read once, not once from each of its characters.
export const SUBJECT = /(?<![\w$])(?:(?:typeof\s+)?[\w$]+((?:\.[\w$]+)+)|typeof\s+[\w$]+|type\(\s*[\w$]+\s*\))/;

// The text a switch decides on: its subject and its case labels, or every condition of an if/else-if or if/elif chain.
function tested(node) {
  if (node.type === 'if_statement') {
    const out = node.namedChildren.filter((c) => c.type === 'elif_clause').map((c) => field(c, 'condition')?.text ?? '');
    for (let n = node; n; n = nextInChain(n)) out.push(field(n, 'condition')?.text ?? '');
    return out;
  }
  const subject = field(node, 'value') ?? field(node, 'subject') ?? node.namedChildren[0];
  const labels = descendants(node, new Set(['declaration_pattern', 'type_pattern', 'recursive_pattern', 'constant_pattern'])).map((p) => `is ${(field(p, 'type') ?? p).text}`);
  return [subject?.text ?? '', ...labels];
}

/** What makes two type switches the same: the types they test, or else the discriminant they branch on. Null when neither is read. */
function switchKey(node) {
  const texts = tested(node);
  const types = [...new Set(texts.flatMap((t) => TYPE_NAMES.flatMap((re) => [...t.matchAll(re)].flatMap((m) => m[1].split(',').map((s) => s.trim()).filter(Boolean)))))].sort();
  if (types.length > 0) return `types:${types.join(',')}`;
  const subject = texts.map((t) => SUBJECT.exec(t)).find(Boolean);
  return subject ? `subject:${subject[1] ?? subject[0].replace(/(?<![\w$])[\w$]+(?=\s*\)?$)/, '_')}` : null;
}

const ownerOf = (node) => { for (let n = node.parent; n; n = n.parent) if (SCOPES.has(n.type)) return n.startIndex; return -1; };

/** repeated-type-switch on one product file the change touched: { file, tree, added, language, test }. */
export function scoreRepeatedSwitch(ctx, { file, tree, added, language, test }) {
  if (test) return;
  const switches = descendants(tree.rootNode, CANDIDATES).filter((n) => typeBranches(n) >= 2).map((n) => ({ line: lineOf(n), key: switchKey(n), owner: ownerOf(n) })).filter((s) => s.key);
  for (const s of switches.filter((x) => inAdded(added, x.line))) {
    const owners = new Set(switches.filter((o) => o.key === s.key).map((o) => o.owner));
    if (owners.size > 1) report(ctx, { rule: 'repeated-type-switch', file, line: s.line, name: s.key, value: owners.size, limit: 1 }, language);
  }
}

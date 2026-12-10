// quality/module-state.mjs: module-state (OCP-10, CH13-3; Pylint W0603): state at module level that a function writes, which every
// caller then shares and any of them can change. It fails a change, by its calibration (findings.mjs). Its forms:
// - Python: a global statement in a function, the only way a function can write a module's name.
// - JavaScript and TypeScript: a module-level let or var that a function assigns, unless the function declares its own of that name.
// - C#: a static field that is neither readonly nor const and that a method assigns.
// A write is reported when the change added it or added the state it writes, so old state the change left alone says nothing.

import { inAdded, report } from './findings.mjs';
import { descendants, field, lineOf } from './nodes.mjs';
import { declaredNames, scoreWrites } from './state-writes.mjs';

const JS = new Set(['javascript', 'typescript', 'tsx']);

// The module-level names a JavaScript or TypeScript file may reassign, with their lines: let and var at the top, exported or not.
function jsState(root) {
  const tops = root.namedChildren.map((c) => (c.type === 'export_statement' ? field(c, 'declaration') ?? c : c));
  const mutable = tops.filter((c) => c.type === 'variable_declaration' || (c.type === 'lexical_declaration' && c.firstChild?.type === 'let'));
  return new Map(mutable.flatMap((d) => declaredNames(d).map((name) => [name, lineOf(d)])));
}

// The static fields of a C# file that are neither readonly nor const, with their lines.
function csState(root) {
  const fields = descendants(root, new Set(['field_declaration'])).filter((f) => {
    const mods = f.namedChildren.filter((c) => c.type === 'modifier').map((c) => c.text);
    return mods.includes('static') && !mods.includes('readonly') && !mods.includes('const');
  });
  return new Map(fields.flatMap((f) => declaredNames(f).map((name) => [name, lineOf(f)])));
}

// The module-level state of a file, by name, in the languages read here, or none.
function stateOf(root, language) {
  if (JS.has(language)) return jsState(root);
  return language === 'c-sharp' ? csState(root) : new Map();
}

/** module-state on one product file the change touched: { file, tree, added, language, test }. */
export function scoreModuleState(ctx, { file, tree, added, language, test }) {
  if (test) return;
  if (language === 'python') {
    for (const g of descendants(tree.rootNode, new Set(['global_statement'])).filter((n) => inAdded(added, lineOf(n)))) {
      report(ctx, { rule: 'module-state', file, line: lineOf(g), name: g.namedChildren.map((c) => c.text).join(', '), value: 1, limit: 0 }, language);
    }
    return;
  }
  const state = stateOf(tree.rootNode, language);
  if (state.size > 0) scoreWrites(ctx, { file, tree, added, language, state });
}

// quality/export-growth.mjs: export-growth (Clean Code G8: too much information), in product code. How many names a change adds to
// what one module or class offers: a JavaScript or TypeScript module's exports, a Python module's public names (its __all__, or else
// its top-level functions and classes without a leading underscore), and a C# class's public members, each class counted on its own.
// Names the module or class already offered before the change are not counted, so moving or rewriting them is not growth. A file the
// change created is not held to it: a new module offers what it is for, and that was 5 of its 7 fires in the audit of 2026-12-17. More
// than quality.change.exports_added in one change is reported.

import { exportsAdded } from './exports.mjs';
import { inAdded, report } from './findings.mjs';
import { descendants, field, lineOf } from './nodes.mjs';
import { parseSource } from './parse.mjs';
import { exportsOf } from './python-exports.mjs';

const CS_TYPES = new Set(['class_declaration', 'struct_declaration', 'record_declaration', 'interface_declaration']);
const WHOLE = [[1, Number.MAX_SAFE_INTEGER]];

const isPublic = (member) => member.namedChildren.some((c) => c.type === 'modifier' && c.text === 'public');
const memberName = (m) => (field(m, 'name') ?? descendants(m, new Set(['variable_declarator'])).map((d) => field(d, 'name'))[0])?.text ?? String(lineOf(m));
const publicAdded = (c, added) => (field(c, 'body')?.namedChildren ?? []).filter((m) => isPublic(m) && inAdded(added, lineOf(m))).map(memberName);

// [{ key, line, name?, names }] for each module or class of the file, with the names the change added to it.
const GROWTH = {
  python: (tree, added) => [{ key: '', line: 1, names: exportsOf(tree).filter((x) => inAdded(added, x.line)).map((x) => x.name) }],
  'c-sharp': (tree, added) => descendants(tree.rootNode, CS_TYPES).map((c) => ({ key: field(c, 'name')?.text ?? '', line: lineOf(c), name: field(c, 'name')?.text, names: publicAdded(c, added) })),
};
const scriptGrowth = (tree, added) => [{ key: '', line: 1, names: exportsAdded(tree, added).map((x) => x.name) }];
const growthOf = (language) => GROWTH[language] ?? scriptGrowth;

// Every name each module or class offered before the change, by key, read only for a file that grew past the limit.
async function offeredBefore(ctx, file, language) {
  const text = ctx.before?.get(file);
  if (typeof text !== 'string') return new Map();
  const parsed = await parseSource(file, text);
  try {
    return new Map((parsed?.tree ? growthOf(language)(parsed.tree, WHOLE) : []).map((g) => [g.key, new Set(g.names)]));
  } finally { parsed?.tree?.delete(); }
}

/** export-growth on one product file the change touched: { file, tree, added, language, test }. */
export async function scoreExportGrowth(ctx, { file, tree, added, language, test }) {
  const limit = ctx.limits.change.exports_added;
  const created = typeof ctx.before?.get(file) !== 'string';
  const grown = test || created ? [] : growthOf(language)(tree, added).filter((g) => g.names.length > limit);
  const before = grown.length > 0 ? await offeredBefore(ctx, file, language) : new Map();
  for (const { key, line, name, names } of grown) {
    const count = names.filter((n) => !before.get(key)?.has(n)).length;
    if (count > limit) report(ctx, { rule: 'export-growth', file, line, ...(name ? { name } : {}), value: count, limit });
  }
}

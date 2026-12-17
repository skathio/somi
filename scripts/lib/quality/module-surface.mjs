// quality/module-surface.mjs: what a module offers, compared with its version before the change: the names it exported before and
// after, for contract-changed (contracts.mjs), and the namespaces a C# file newly uses, for the folders quality.forbid_imports names.

import { exportsAdded } from './exports.mjs';
import { descendants, field } from './nodes.mjs';
import { exportsOf } from './python-exports.mjs';
import { typesOf } from './class-model.mjs';

const EVERY_LINE = [[1, Number.MAX_SAFE_INTEGER]];
const JS_FAMILY = new Set(['javascript', 'typescript', 'tsx']);

// The namespaces a C# file's using directives name, aliases left out.
const USINGS = (root) => descendants(root, new Set(['using_directive'])).filter((n) => !field(n, 'name'))
  .map((n) => n.namedChildren.filter((c) => c.type === 'qualified_name' || c.type === 'identifier').at(-1)?.text ?? null);
const groupOf = (language) => (JS_FAMILY.has(language) ? 'js' : language);

// Names a module still offers without declaring them as its own exports, so taking one out of its exports removes nothing a caller
// can import: a JavaScript re-export (`export { a } from`, and `export * from` as '*'), and in Python a decorated definition, a name
// imported at the top or a top-level assignment. Moving a function to a new file and re-exporting it, or decorating it, kept every
// caller working and still failed contract-changed.
const nameOfSpec = (spec) => (field(spec, 'alias') ?? field(spec, 'name') ?? spec).text.split('.').pop();
const OFFERED = {
  js: (n) => (n.type === 'export_statement' && field(n, 'source') ? (n.namedChildren.find((c) => c.type === 'export_clause')?.namedChildren.map(nameOfSpec) ?? ['*']) : []),
  python: (n) => {
    if (n.type === 'decorated_definition') return [field(field(n, 'definition'), 'name')?.text];
    if (n.type === 'import_from_statement') return n.children.some((c) => c.type === 'wildcard_import') ? ['*'] : n.namedChildren.slice(1).map(nameOfSpec);
    if (n.type === 'import_statement') return n.namedChildren.map(nameOfSpec);
    const target = n.type === 'expression_statement' && n.namedChildren[0]?.type === 'assignment' ? field(n.namedChildren[0], 'left') : null;
    return target?.type === 'identifier' ? [target.text] : [];
  },
};
const offeredBy = (tree, group) => new Set((OFFERED[group] ? tree.rootNode.namedChildren.flatMap(OFFERED[group]) : []).filter(Boolean));

function exportNames(tree, language) {
  if (JS_FAMILY.has(language)) return exportsAdded(tree, EVERY_LINE).map((x) => x.name);
  return language === 'python' ? exportsOf(tree).map((x) => x.name) : [];
}

/** What a product file's version offers: { exports, offered, usings, types }. */
export function surfaceOf(tree, language) {
  const group = groupOf(language);
  const usings = group === 'c-sharp' ? USINGS(tree.rootNode).filter(Boolean) : [];
  return { exports: exportNames(tree, language), offered: offeredBy(tree, group), usings, types: typesOf(tree) };
}

/**
 * What contracts.mjs and the C# forbidden imports need from one product file. now and before are surfaceOf the file after and before
 * the change, before null for a new file.
 */
export function scoreSurface(ctx, { file, language, now, before }) {
  const gone = (n) => !now.exports.includes(n) && !now.offered.has(n) && !now.offered.has('*');
  const removed = before ? before.exports.filter(gone) : [];
  if (removed.length > 0) (language === 'python' ? ctx.shapes.pyRemoved : ctx.coupling.removed).push({ file, names: removed });
  const fresh = now.usings.filter((u) => !(before?.usings ?? []).includes(u));
  if (fresh.length > 0 && ctx.forbid.length > 0) ctx.shapes.csUsings.push({ file, names: fresh });
}

// quality/module-surface.mjs: what a module offers and what it reaches for, compared with its version before the change.
// - io-import-added (DIP-1, dependency direction): a module that imported nothing that does I/O gains such an import, so code that
//   was pure now depends on the file system, the network or a process. JavaScript and TypeScript (Node's fs, net, http, https, http2,
//   child_process, dgram, tls and dns), Python (socket, subprocess, shutil, sqlite3, the HTTP and mail clients) and C# (System.IO,
//   System.Net and the SQL clients). A new module is not one that gained an import. It fails a change, by its calibration.
// - The names a module exported before and after, for contract-changed and shared-code-changed (contracts.mjs), and the namespaces
//   a C# file newly uses, for the folders quality.forbid_imports names.

import { exportsAdded } from './exports.mjs';
import { report } from './findings.mjs';
import { descendants, field, lineOf } from './nodes.mjs';
import { exportsOf } from './python-exports.mjs';
import { contractsOf } from './interfaces.mjs';
import { typesOf } from './class-model.mjs';

const EVERY_LINE = [[1, Number.MAX_SAFE_INTEGER]];
const JS_IO = /^(node:)?(fs|fs\/promises|net|http|https|http2|child_process|dgram|tls|dns|dns\/promises)$/;
const PY_IO = /^(socket|subprocess|shutil|sqlite3|ftplib|smtplib|http\.client|urllib\.request|requests|httpx|aiohttp)(\.|$)/;
const CS_IO = /^(System\.(IO|Net)|(System|Microsoft)\.Data\.SqlClient)(\.|$)/;
const JS_FAMILY = new Set(['javascript', 'typescript', 'tsx']);

const stringIn = (node) => (node ? descendants(node, new Set(['string_fragment']))[0]?.text ?? null : null);

// Every module a file imports, as { spec, line }: an import or a literal require() in JavaScript and TypeScript, an import or
// from-import in Python, a using directive in C#.
const IMPORTS = {
  js: (root) => descendants(root, new Set(['import_statement', 'call_expression'])).map((n) => {
    if (n.type === 'import_statement') return { spec: stringIn(field(n, 'source')), line: lineOf(n) };
    const callee = field(n, 'function');
    return callee?.type === 'import' || callee?.text === 'require' ? { spec: stringIn(field(n, 'arguments')), line: lineOf(n) } : null;
  }),
  python: (root) => descendants(root, new Set(['import_statement', 'import_from_statement'])).flatMap((n) => {
    const module = field(n, 'module_name');
    const names = module ? [module] : n.namedChildren.map((c) => (c.type === 'aliased_import' ? field(c, 'name') : c));
    return names.map((m) => ({ spec: m?.text ?? null, line: lineOf(n) }));
  }),
  'c-sharp': (root) => descendants(root, new Set(['using_directive'])).filter((n) => !field(n, 'name')).map((n) => {
    const target = n.namedChildren.filter((c) => c.type === 'qualified_name' || c.type === 'identifier').at(-1);
    return { spec: target?.text ?? null, line: lineOf(n) };
  }),
};
const IO = { js: JS_IO, python: PY_IO, 'c-sharp': CS_IO };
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

/** What a product file's version offers and reaches for: { exports, offered, io, usings, contracts, types }. */
export function surfaceOf(tree, language) {
  const group = groupOf(language);
  const imports = (IMPORTS[group]?.(tree.rootNode) ?? []).filter((x) => x?.spec);
  const types = typesOf(tree);
  return {
    exports: exportNames(tree, language), offered: offeredBy(tree, group), io: imports.filter((x) => IO[group].test(x.spec)),
    usings: group === 'c-sharp' ? imports.map((x) => x.spec) : [], contracts: contractsOf(types), types,
  };
}

/**
 * io-import-added on one product file, and what contracts.mjs and the C# forbidden imports need from it. now and before are
 * surfaceOf the file after and before the change, before null for a new file. tree is the file after the change.
 */
export function scoreSurface(ctx, { file, language, tree, added, now, before }) {
  if (before && before.io.length === 0 && now.io.length > 0) {
    report(ctx, { rule: 'io-import-added', file, line: now.io[0].line, name: now.io[0].spec, value: now.io.length, limit: 0 }, language);
  }
  const gone = (n) => !now.exports.includes(n) && !now.offered.has(n) && !now.offered.has('*');
  const removed = before ? before.exports.filter(gone) : [];
  if (removed.length > 0) (language === 'python' ? ctx.shapes.pyRemoved : ctx.coupling.removed).push({ file, names: removed });
  if (before && JS_FAMILY.has(language)) {
    const edited = exportsAdded(tree, added).filter((x) => before.exports.includes(x.name));
    if (edited.length > 0) ctx.coupling.edited.push({ file, exports: edited });
  }
  const fresh = now.usings.filter((u) => !(before?.usings ?? []).includes(u));
  if (fresh.length > 0 && ctx.forbid.length > 0) ctx.shapes.csUsings.push({ file, names: fresh });
}

// quality/dependency-spread.mjs: dependency-spread (Clean Code CH8-1 and CH8-5: keep third-party code behind a boundary), across the
// JavaScript, TypeScript and Python product files a change touched. How many of them the change makes import one third-party package
// that they did not import before. A package is an import that is not relative, not a module of the repository (an alias of the root
// tsconfig.json included), and not the language's own library: node: and Node's built-in modules, or Python's standard library. More
// than quality.change.package_files files is reported, once per package.

import { builtinModules } from 'node:module';
import { report } from './findings.mjs';
import { importsOf as scriptImports, resolveImport } from './imports.mjs';
import { importsIn } from './python.mjs';
import { dotted, importsOf as pythonImports } from './python-imports.mjs';
import { PYTHON_STDLIB } from './python-stdlib.mjs';

const NODE_BUILTINS = new Set(builtinModules.map((m) => m.replace(/^node:/, '').split('/')[0]));
// An import that names a path, a subpath import (#x) or a conventional root alias (@/x, ~/x) is the project's own.
const LOCAL = /^([./#~]|@\/)/;

// The package a JavaScript or TypeScript import names, or null for one of the repository's own or Node's.
function scriptPackage(spec, { file, files, aliases }) {
  if (LOCAL.test(spec) || spec.startsWith('node:') || resolveImport(spec, file, files, aliases)) return null;
  const name = spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/');
  return NODE_BUILTINS.has(name) ? null : name;
}

// The package a Python import names, or null for a relative import, the standard library, or a folder or module of the repository.
function pythonPackage(imp, own) {
  const name = imp.absolute ? imp.parts[0] : null;
  return name && !PYTHON_STDLIB.has(name) && !own.has(name) ? name : null;
}

const READERS = {
  js: { now: (r, env) => scriptImports(r.text).map((i) => scriptPackage(i.spec, env)), before: (r, text, env) => scriptImports(text).map((i) => scriptPackage(i.spec, env)) },
  py: { now: (r, env) => r.imports.map((i) => pythonPackage(i, env.own)), before: async (r, text, env) => (await importsIn(r.file, text)).map((i) => pythonPackage(i, env.own)) },
};

/** Keeps what dependency-spread needs from one product file the change touched: { file, family, language, tree, text }. */
export function recordPackages(ctx, { file, family, tree, text }) {
  if (!READERS[family]) return;
  ctx.spread.push({ file, family, text, imports: family === 'py' ? pythonImports(tree, file) : [] });
}

/** dependency-spread over every file recordPackages kept. aliases are the root tsconfig's, as gate.mjs reads them. */
export async function scoreDependencySpread(ctx, aliases) {
  const files = new Set(ctx.repoFiles);
  const own = new Set(ctx.repoFiles.filter((f) => /\.py$/i.test(f)).flatMap((f) => dotted(f)));
  const users = new Map();
  const use = (family, name, file) => { const key = `${family}:${name}`; users.set(key, { name, files: [...(users.get(key)?.files ?? []), file] }); };
  for (const r of ctx.spread) {
    const env = { file: r.file, files, aliases, own };
    const old = new Set(ctx.before.has(r.file) ? await READERS[r.family].before(r, ctx.before.get(r.file), env) : []);
    for (const name of new Set(READERS[r.family].now(r, env))) if (name && !old.has(name)) use(r.family, name, r.file);
  }
  const limit = ctx.limits.change.package_files;
  for (const { name, files: list } of users.values()) {
    if (list.length > limit) report(ctx, { rule: 'dependency-spread', file: list[0], line: 1, name, value: list.length, limit, reason: list.join(', ') });
  }
}

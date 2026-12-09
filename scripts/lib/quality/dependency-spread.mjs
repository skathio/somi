// quality/dependency-spread.mjs: dependency-spread (Clean Code CH8-1 and CH8-5: keep third-party code behind a boundary), across the
// JavaScript, TypeScript and Python product files a change touched. How many of them the change makes import one third-party package
// that they did not import before. A package is an import that is not relative, not a module of the repository (an alias of the root
// tsconfig.json and a package a package.json of the repository names included), and not the language's own library: node: and Node's
// built-in modules, or Python's standard library. More than quality.change.package_files files is reported, once per package.
//
// What the finding means depends on how the repository used the package before the change. A package that more than the limit's
// product files already imported is one the project composes with directly, such as its UI library or framework: spreading it further
// is established-dependency-spread, advice. A package new to the repository, or one that at most the limit's files imported, such as an
// SDK kept behind an adapter, is dependency-spread: the change spreads it past a boundary the project had kept.

import { builtinModules } from 'node:module';
import { filesAt } from '../git-tree.mjs';
import { report } from './findings.mjs';
import { importsOf as scriptImports, resolveImport } from './imports.mjs';
import { importsIn } from './python.mjs';
import { dotted, importsOf as pythonImports } from './python-imports.mjs';
import { PYTHON_STDLIB } from './python-stdlib.mjs';

const NODE_BUILTINS = new Set(builtinModules.map((m) => m.replace(/^node:/, '').split('/')[0]));
// An import that names a path, a subpath import (#x) or a conventional root alias (@/x, ~/x) is the project's own.
const LOCAL = /^([./#~]|@\/)/;

// The package a JavaScript or TypeScript import names, or null for one of the repository's own or Node's. A package a package.json of
// the repository names is its own, as a package of a monorepo's workspace is.
function scriptPackage(spec, { file, files, aliases, workspace }) {
  if (LOCAL.test(spec) || spec.startsWith('node:') || resolveImport(spec, file, files, aliases)) return null;
  const name = spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/');
  return NODE_BUILTINS.has(name) || workspace.has(name) ? null : name;
}

const nameIn = (text) => { try { const name = JSON.parse(text)?.name; return typeof name === 'string' ? name : null; } catch { return null; } };
const folderOf = (file) => (file.includes('/') ? file.slice(0, file.lastIndexOf('/') + 1) : '');

// The names the repository's package.json files give their packages, so that a change cannot exempt a package by naming it. A manifest
// under a skipped folder (fixtures, vendor, examples) names nothing, as a fixture often carries a real package's name. A manifest the
// change left alone names its package. One it changed names what it named before, and in a project also what it names after, so a
// workspace package the change renames is still the project's own. One it added names its package only in a project, and only when its
// folder holds JavaScript or TypeScript code, as a package the change creates does. In a benchmark only names from before the change
// count. At most `cap` manifests are read, and one that does not parse, or whose name is not a string, names nothing.
function workspaceNames(ctx, { cap, familyOf, skipped }) {
  const manifests = ctx.repoFiles.filter((f) => (f === 'package.json' || f.endsWith('/package.json')) && !skipped.test(f)).slice(0, cap);
  if (manifests.length === 0) return new Set();
  const touched = manifests.filter((f) => ctx.changedFiles.has(f));
  const before = touched.length ? filesAt(ctx.root, ctx.from, touched) : new Map();
  const after = filesAt(ctx.root, ctx.to, manifests);
  const project = ctx.mode !== 'benchmark';
  const holdsCode = (manifest) => ctx.repoFiles.some((f) => f.startsWith(folderOf(manifest)) && familyOf(f) === 'js');
  const namesOf = (f) => {
    const now = nameIn(after.get(f) ?? '');
    if (!ctx.changedFiles.has(f)) return [now];
    if (before.has(f)) return [nameIn(before.get(f)), project ? now : null];
    return [project && holdsCode(f) ? now : null];
  };
  return new Set(manifests.flatMap(namesOf).filter(Boolean));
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

// The packages one product file imports, by its family's reader.
const packagesIn = (family, file, text, env) => READERS[family].before({ file }, text, env);

// How many product files imported the package before the change: each file the change left alone as it is, and each file it changed or
// deleted as it was, so a file the change moves counts once, at its old place. A file whose text does not name the package is not read,
// so the count costs a parse only for files that may import it. The files left alone are those `texts` holds, so past its cap the count
// is low, and the finding errs towards dependency-spread. A file under a skipped folder is not product code, so it does not count.
async function importersBefore(ctx, { family, name }, { texts, familyOf, skipped, env }) {
  const unchanged = [...texts].filter(([file]) => !ctx.changedFiles.has(file));
  let count = 0;
  for (const [file, text] of [...unchanged, ...ctx.before]) {
    if (ctx.isTest(file) || skipped.test(file) || familyOf(file) !== family || !text.includes(name)) continue;
    if ((await packagesIn(family, file, text, { ...env, file })).includes(name)) count += 1;
  }
  return count;
}

/**
 * dependency-spread and established-dependency-spread over every file recordPackages kept. aliases are the root tsconfig's, as gate.mjs
 * reads them; texts are the repository's files after the change, as gate.mjs reads them for its import graph; familyOf(file) gives a
 * file's family; skipped matches the paths gate.mjs does not score. Reports at most one finding per package, and nothing when no package
 * is over the limit.
 */
export async function scoreDependencySpread(ctx, aliases, { texts = new Map(), familyOf = () => null, skipped = /$^/ } = {}) {
  const files = new Set(ctx.repoFiles);
  const own = new Set(ctx.repoFiles.filter((f) => /\.py$/i.test(f)).flatMap((f) => dotted(f)));
  const workspace = ctx.spread.some((r) => r.family === 'js') ? workspaceNames(ctx, { cap: ctx.maxGraphFiles, familyOf, skipped }) : new Set();
  const users = new Map();
  const use = (family, name, file) => { const key = `${family}:${name}`; users.set(key, { family, name, files: [...(users.get(key)?.files ?? []), file] }); };
  for (const r of ctx.spread) {
    const env = { file: r.file, files, aliases, own, workspace };
    const old = new Set(ctx.before.has(r.file) ? await READERS[r.family].before(r, ctx.before.get(r.file), env) : []);
    for (const name of new Set(READERS[r.family].now(r, env))) if (name && !old.has(name)) use(r.family, name, r.file);
  }
  const limit = ctx.limits.change.package_files;
  for (const user of users.values()) {
    if (user.files.length <= limit) continue;
    const before = await importersBefore(ctx, user, { texts, familyOf, skipped, env: { files, aliases, own, workspace } });
    const rule = before > limit ? 'established-dependency-spread' : 'dependency-spread';
    report(ctx, { rule, file: user.files[0], line: 1, name: user.name, value: user.files.length, limit, importers_before: before, reason: user.files.join(', ') });
  }
}

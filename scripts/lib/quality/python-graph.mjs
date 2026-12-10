// quality/python-graph.mjs: the import graph of a version of the repository's Python modules, for python-coupling.mjs. Only imports
// that run when a module loads count. An absolute import is matched against the end of a file's path, and one that matches more than
// one file is not followed. Modules are parsed only as a search reaches them.

import { parseSource } from './parse.mjs';
import { dotted, endsWith, importsOf } from './python-imports.mjs';

/** The file an import's module parts name among `files` (each { file, parts }), or null when none or more than one does. */
function resolve(parts, absolute, files) {
  const key = parts.join('/');
  const found = files.filter((f) => (absolute ? endsWith(f.parts, parts) : f.parts.join('/') === key));
  return found.length === 1 ? found[0].file : null;
}

async function edgesIn(file, text, files) {
  if (!text || !/\bimport\b/.test(text)) return [];
  const parsed = await parseSource(file, text);
  try {
    if (!parsed?.tree) return [];
    const targets = importsOf(parsed.tree, file, { runtime: true }).flatMap((imp) => [
      resolve(imp.parts, imp.absolute, files),
      // `from pkg import mod` imports the module pkg/mod.py as well as a name of pkg.
      ...(imp.names ?? []).map((name) => resolve([...imp.parts, name], imp.absolute, files)),
    ]);
    return [...new Set(targets.filter((t) => t && t !== file))];
  } catch (e) {
    // A module nested too deeply to walk has no imports that can be followed, as one the parser cannot read has none.
    if (e instanceof RangeError) return [];
    throw e;
  } finally { parsed?.tree?.delete(); }
}

// One version of the repository's Python modules, before or after the change, with each module's imports read once, when asked for.
export function version(texts) {
  const files = [...texts.keys()].map((file) => ({ file, parts: dotted(file) }));
  const edges = new Map();
  return (file) => {
    if (!edges.has(file)) edges.set(file, edgesIn(file, texts.get(file), files));
    return edges.get(file);
  };
}

/** Whether `to` can be reached from `from` along imports, and the path when it can. */
export async function pathBetween(edgesOf, from, to, skip) {
  const back = new Map([[from, null]]);
  const queue = [from];
  while (queue.length > 0) {
    const at = queue.shift();
    if (at === to) {
      const out = [];
      for (let n = to; n !== null; n = back.get(n)) out.unshift(n);
      return out;
    }
    for (const next of await edgesOf(at)) if (!back.has(next) && !skip(next)) { back.set(next, at); queue.push(next); }
  }
  return null;
}

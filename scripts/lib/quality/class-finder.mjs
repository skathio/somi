// quality/class-finder.mjs: the classes of a file as { name, bases, line }, and a way to find one by name among the repository's files,
// for inheritance.mjs. A base is found by name: a class of that name in the same file, else the one class of that name in the
// repository's files of the same language family. A name two files define is not followed, so a collision cannot make a line of bases
// longer than it is.

import { baseNames } from './class-model.mjs';
import { descendants, field, lineOf } from './nodes.mjs';
import { parseSource } from './parse.mjs';

const CLASSES = new Set(['class_declaration', 'class', 'class_definition', 'record_declaration', 'abstract_class_declaration']);

/** Every class in a tree: [{ name, bases, line }], where bases are the simple names it extends. */
export function classesOf(tree) {
  return descendants(tree.rootNode, CLASSES).filter((c) => field(c, 'name')).map((c) => ({
    name: field(c, 'name').text, bases: baseNames(c), line: lineOf(c),
  }));
}

// A file nested too deeply to walk declares no class that can be followed, as in type-index.mjs, so it cannot stop the gate.
function readClasses(p) {
  try { return p?.tree ? classesOf(p.tree) : []; } catch (e) { if (e instanceof RangeError) return []; throw e; } finally { p?.tree?.delete(); }
}

/** A way to find a class by name in the repository's files, given as texts, parsing a file only when its text names such a class. */
export function classFinder(texts, family) {
  const parsed = new Map();
  const byName = new Map();
  const classesIn = async (file) => {
    if (!parsed.has(file)) parsed.set(file, parseSource(file, texts.get(file)).then(readClasses));
    return parsed.get(file);
  };
  return async (name, from) => {
    if (!byName.has(name)) {
      const pattern = new RegExp(`\\b(class|record)\\s+${name.replace(/[^\w$]/g, '')}\\b`);
      const files = [...texts.keys()].filter((f) => family(f) && pattern.test(texts.get(f)));
      const found = [];
      for (const file of files) for (const c of await classesIn(file)) if (c.name === name) found.push({ file, ...c });
      byName.set(name, found);
    }
    const found = byName.get(name);
    const local = found.filter((c) => c.file === from);
    if (local.length === 1) return local[0];
    return found.length === 1 ? found[0] : null;
  };
}

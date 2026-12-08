// quality/type-index.mjs: the classes and interfaces of the repository's files, found by name, for the checks that follow a class to
// the types it extends or implements. A type is found as inheritance.mjs finds a base class: the asking file's own of that name, else
// the one of that name in the repository's files of the same language family. A name two files declare is not followed, so a
// collision cannot join a class to the wrong base. A file is parsed only when its text names the type looked for.

import { typesOf } from './class-model.mjs';
import { parseSource } from './parse.mjs';

// `$` is part of a JavaScript name, and escaped so the pattern reads it as a character rather than the end of the text.
const word = (name) => new RegExp(`(?<![\\w$])${name.replace(/[^\w$]/g, '').replace(/\$/g, '\\$')}(?![\\w$])`);

/**
 * Types found by name among the repository's files (a Map of file to text), parsing a file only when its text names the type. familyOf
 * gives a file's language family, so a name is looked for only among files of the family asking.
 */
export function typeIndex(texts, familyOf) {
  const parsed = new Map();
  const typesIn = (file) => {
    if (!parsed.has(file)) parsed.set(file, readTypes(file, texts.get(file)));
    return parsed.get(file);
  };
  const filesNaming = (name, family) => [...texts.keys()].filter((f) => familyOf(f) === family && word(name).test(texts.get(f)));
  /** The one type of this name: the file's own when it has one, else the one the family's files declare, or null. */
  const find = async (name, from, family) => {
    const own = (await typesIn(from)).filter((t) => t.name === name);
    if (own.length === 1) return { file: from, type: own[0] };
    const found = [];
    for (const file of filesNaming(name, family)) for (const t of await typesIn(file)) if (t.name === name) found.push({ file, type: t });
    return found.length === 1 ? found[0] : null;
  };
  /** How many classes in the family's files name `name` among their bases, where that name is the type `declaredIn` declares. */
  const implementers = async (name, family, declaredIn) => {
    let n = 0;
    for (const file of filesNaming(name, family)) {
      const users = (await typesIn(file)).filter((t) => t.kind !== 'interface' && t.bases.includes(name));
      if (users.length > 0 && (await find(name, file, family))?.file === declaredIn) n += users.length;
    }
    return n;
  };
  return { typesIn, find, implementers };
}

// A file nested too deeply to walk, or one the parser cannot read, declares nothing that can be followed.
async function readTypes(file, text) {
  if (typeof text !== 'string') return [];
  const p = await parseSource(file, text);
  try { return p?.tree ? typesOf(p.tree) : []; } catch (e) { if (e instanceof RangeError) return []; throw e; } finally { p?.tree?.delete(); }
}

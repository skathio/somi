// quality/inheritance.mjs: inheritance-depth (Chidamber and Kemerer's DIT; CA1501, Sonar S110, Pylint R0901), in JavaScript, TypeScript,
// Python and C#: how many ancestor classes defined in the repository a class has, along its longest line of bases. A base from outside
// the repository, such as React's Component or Django's Model, ends the line, since its depth is not the project's to change. A base is
// found by name: a class of that name in the same file, else the one class of that name in the repository's files of the same language
// family. A name two files define is not followed, so a collision cannot make a line longer than it is. A class is reported when the
// change wrote its first line, that is when it is new or its bases changed, and its depth is over design.inheritance_depth.

import { classesOf, classFinder } from './class-finder.mjs';
import { inAdded, report } from './findings.mjs';
import { languageOf } from './parse.mjs';

// A long line of bases is followed this far at most, so a malformed or cyclic hierarchy costs a bounded amount.
const MAX_DEPTH = 100;

/**
 * A class's depth, remembered per class, so a class many lines reach (a diamond, or a ladder of classes with two bases each) is followed
 * once and the cost grows with the number of classes, not the number of lines through them. A class already on the line being followed
 * ends it, so a cyclic hierarchy stops.
 */
export function depthFinder(find) {
  const known = new Map();
  const onLine = new Set();
  const depthOf = async (cls) => {
    const key = `${cls.file}:${cls.line}`;
    if (known.has(key)) return known.get(key);
    if (onLine.has(key) || onLine.size >= MAX_DEPTH) return 0;
    onLine.add(key);
    let depth = 0;
    for (const name of cls.bases) {
      const base = await find(name, cls.file);
      if (base) depth = Math.max(depth, 1 + (await depthOf(base)));
    }
    onLine.delete(key);
    known.set(key, depth);
    return depth;
  };
  return depthOf;
}

/** The classes of one product file whose first line the change wrote, kept for scoreInheritance: { file, tree, added }. */
export const touchedClasses = ({ file, tree, added }) => classesOf(tree).filter((c) => c.bases.length > 0 && inAdded(added, c.line)).map((c) => ({ file, ...c }));

/** inheritance-depth on the classes kept, against the repository's files after the change. familyOf names a file's language family. */
export async function scoreInheritance(ctx, texts, familyOf) {
  const finders = new Map();
  const limit = ctx.limits.design.inheritance_depth;
  for (const cls of ctx.classes) {
    const family = familyOf(languageOf(cls.file));
    if (!finders.has(family)) finders.set(family, depthFinder(classFinder(texts, (f) => familyOf(languageOf(f)) === family)));
    const depth = await finders.get(family)(cls);
    if (depth > limit) report(ctx, { rule: 'inheritance-depth', file: cls.file, line: cls.line, name: cls.name, value: depth, limit });
  }
}

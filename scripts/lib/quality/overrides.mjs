// quality/overrides.mjs: three checks on a method a change adds to a class that overrides one of a base class in the repository. The
// base is found by name, in the same file first and else as the one class of that name in the repository's files of the same family,
// as inheritance.mjs finds it; a base from outside the repository (Error, Exception, a framework's class) ends the search, so nothing
// is said about it. In C# only a method marked override is one; elsewhere a method is one when a base declares the same name.
// Constructors and static methods are not overrides. Which of the three fail a change and which advise is in findings.mjs:
// - degenerate-override (Liskov's substitution rule, LSP-16): the override is empty or only throws while the base method works, so a
//   caller holding the base type gets less than it was promised. An empty override with a comment saying why, a deliberate no-op, is
//   left alone. JavaScript, TypeScript, Python and C#.
// - override-arity (Pylint W0221): the override requires a parameter the base does not, or, in Python, drops one the base takes, so a
//   call that works on the base fails on it. JavaScript and Python, where no compiler says so.
// - concrete-override (DIP-9): the override replaces a base method that works, the inheritance that is hardest to read. TypeScript,
//   Python and C#.

import { inAdded } from './findings.mjs';
import { MAX_BASES } from './class-model.mjs';
import { judge } from './override-rules.mjs';

const CONSTRUCTOR = /^(constructor|__init__|__new__)$/;

/** Keeps each class of a product file with the methods the change added to it, for scoreOverrides: { file, language, types, added }. */
export function recordOverrides(ctx, { file, language, types, added }) {
  for (const type of types.filter((t) => t.kind !== 'interface' && t.bases.length > 0)) {
    const methods = type.members.filter((m) => m.kind === 'method' && !m.static && !CONSTRUCTOR.test(m.name) && inAdded(added, m.line) && (language !== 'c-sharp' || m.override));
    if (methods.length > 0) ctx.shapes.overrides.push({ file, language, type, methods });
  }
}

// The method of this name the nearest base declares, following bases of bases up to MAX_BASES deep.
async function baseMethod(index, { file, family, type, name }, depth = 0) {
  if (depth >= MAX_BASES) return null;
  for (const base of type.bases) {
    const found = await index.find(base, file, family);
    if (!found || (found.file === file && found.type.line === type.line)) continue;
    const own = found.type.members.find((m) => m.kind === 'method' && m.name === name);
    const further = own ?? (await baseMethod(index, { file: found.file, family, type: found.type, name }, depth + 1));
    if (further) return further;
  }
  return null;
}

/** The three checks on the methods recordOverrides kept. index is type-index.mjs's typeIndex; familyOf names a file's family. */
export async function scoreOverrides(ctx, index, familyOf) {
  for (const { file, language, type, methods } of ctx.shapes.overrides) {
    const family = familyOf(file);
    for (const method of methods) {
      const base = await baseMethod(index, { file, family, type, name: method.name });
      if (base) judge(ctx, { file, language, method, base });
    }
  }
}

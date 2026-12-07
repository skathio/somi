// quality/cs-forbidden.mjs: forbidden-import for C#. A C# file is held to the folders quality.forbid_imports names: a using directive of a
// namespace that a file in a forbidden folder declares is an import across that line, and fails as forbidden-import does in the other
// languages.

import { languageOf } from './parse.mjs';

const NAMESPACE = /\bnamespace\s+([\w.]+)/g;

// The first C# file under `folder` that declares one of `names` as its namespace, with the name, or null.
function declaring(texts, folder, names, from) {
  for (const [target, text] of texts) {
    if (!target.startsWith(folder) || languageOf(target) !== 'c-sharp' || target === from) continue;
    const declared = new Set([...text.matchAll(NAMESPACE)].map((m) => m[1]));
    const name = names.find((n) => declared.has(n));
    if (name) return { target, name };
  }
  return null;
}

/** forbidden-import for C#: a namespace a file newly uses that a file in a folder it may not import declares. */
export function scoreCsForbidden(ctx, texts) {
  for (const { file, names } of ctx.shapes.csUsings) {
    for (const rule of ctx.forbid.filter((r) => file.startsWith(r.from))) {
      const hit = declaring(texts, rule.to, names, file);
      if (hit) ctx.violations.push({ rule: 'forbidden-import', file, line: 1, name: hit.name, value: 1, limit: 0, other: { file: hit.target, line: 1 }, reason: `${rule.from} may not import ${rule.to}` });
    }
  }
}

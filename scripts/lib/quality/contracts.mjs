// quality/contracts.mjs: contract-changed (OCP-3, ISP-7), what a change does to code other modules depend on: a change removes a name a
// module exported while a module the change left alone still imports it, so the change breaks a caller it did not look at. JavaScript
// and TypeScript from the import graph, Python from its imports. It fails a change, by its calibration (findings.mjs). C#'s forbidden
// imports are cs-forbidden.mjs's.

import { report } from './findings.mjs';
import { languageOf } from './parse.mjs';
import { importsIn } from './python.mjs';
import { isImported, wordOf } from './python-imports.mjs';

/** contract-changed in JavaScript and TypeScript. importers maps each module to [{ from, names }]. */
export function scoreContracts(ctx, importers) {
  for (const { file, names } of ctx.coupling.removed) {
    const left = (importers.get(file) ?? []).filter((u) => !ctx.changedFiles.has(u.from) && u.names !== null);
    for (const name of names) {
      const user = left.find((u) => u.names.includes(name));
      if (user) report(ctx, { rule: 'contract-changed', file, line: 1, name, value: 1, limit: 0, other: { file: user.from, line: 1 } });
    }
  }
}

/** contract-changed in Python: a removed name that a module the change left alone still imports. texts is the repository after it. */
export async function scorePythonContracts(ctx, texts) {
  const removed = ctx.shapes.pyRemoved;
  if (removed.length === 0) return;
  const names = removed.flatMap((r) => r.names);
  const others = [];
  for (const [file, text] of texts) {
    if (languageOf(file) !== 'python' || ctx.changedFiles.has(file) || !names.some((n) => wordOf(n).test(text))) continue;
    others.push({ file, text, imports: await importsIn(file, text) });
  }
  for (const { file, names: gone } of removed) {
    for (const name of gone.filter((n) => isImported(file, n, others))) report(ctx, { rule: 'contract-changed', file, line: 1, name, value: 1, limit: 0 }, 'python');
  }
}

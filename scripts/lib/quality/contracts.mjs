// quality/contracts.mjs: what a change does to code other modules depend on. Both checks fail a change, by their
// calibration (findings.mjs):
// - contract-changed (OCP-3, ISP-7): a change removes a name a module exported while a module the change left alone still imports it,
//   so the change breaks a caller it did not look at. JavaScript and TypeScript from the import graph, Python from its imports.
// - shared-code-changed (SRP-7): a change edits an exported name that product modules in two or more top-level folders import, so one
//   edit reaches code that answers to different owners. JavaScript and TypeScript.
// C#'s forbidden imports are cs-forbidden.mjs's.

import { report } from './findings.mjs';
import { languageOf } from './parse.mjs';
import { importsIn } from './python.mjs';
import { isImported, wordOf } from './python-imports.mjs';

const areaOf = (file) => (file.includes('/') ? file.slice(0, file.indexOf('/')) : '.');
// An importer stands for an owner only when it is product code. A benchmark measures the code as a test checks it, so it is not a
// second owner of what it imports. Docs, examples, fixtures and playgrounds never reach the import graph (gate.mjs).
const BENCHMARK = /(^|\/)(benchmarks?|bench)\//;
const isOwner = (ctx, file) => !ctx.isTest(file) && !BENCHMARK.test(file);

/** contract-changed and shared-code-changed in JavaScript and TypeScript. importers maps each module to [{ from, names }]. */
export function scoreContracts(ctx, importers) {
  for (const { file, names } of ctx.coupling.removed) {
    const left = (importers.get(file) ?? []).filter((u) => !ctx.changedFiles.has(u.from) && u.names !== null);
    for (const name of names) {
      const user = left.find((u) => u.names.includes(name));
      if (user) report(ctx, { rule: 'contract-changed', file, line: 1, name, value: 1, limit: 0, other: { file: user.from, line: 1 } });
    }
  }
  for (const { file, exports } of ctx.coupling.edited) {
    for (const { name, line } of exports) {
      const users = (importers.get(file) ?? []).filter((u) => isOwner(ctx, u.from) && (u.names === null || u.names.includes(name)));
      const areas = new Set(users.map((u) => areaOf(u.from)));
      if (areas.size >= 2) report(ctx, { rule: 'shared-code-changed', file, line, name, value: areas.size, limit: 1 });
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

// quality/interfaces.mjs: three checks on the interfaces a change adds, widens or leans on. An interface is a TypeScript or C#
// interface, a TypeScript abstract class or a Python class with abstract methods (class-model.mjs). Which of the three fail a change
// and which advise is in findings.mjs:
// - interface-widened (ISP-3): a change adds a member to an interface that was there before, and adds it as optional or stubs it in
//   an implementer (an empty body, or one that only throws), so the interface grew for one client and the others carry a stub.
//   TypeScript, Python and C#. The stub is looked for in the files the change touched, where the change that widened it put it.
// - speculative-interface (OCP-8): a change adds an interface or abstract class that at most one class implements, an abstraction
//   with no second case in sight. TypeScript and Python. A TypeScript interface with no method is a data shape, not a contract, and is
//   left out.
// - unused-interface-surface (ISP-1): a function the change adds reads too little of an interface it takes. TypeScript and C#, in
//   interface-surface.mjs.

import { inAdded, report } from './findings.mjs';
import { contractOf } from './class-model.mjs';
import { scoreSurfaces } from './interface-surface.mjs';
import { recordWidened, scoreWidened } from './interface-widened.mjs';

export { recordSurfaces } from './interface-surface.mjs';

const WIDENED = new Set(['typescript', 'tsx', 'python', 'c-sharp']);
const SPECULATIVE = new Set(['typescript', 'tsx', 'python']);
const STUB = new Set(['empty', 'throws']);

const isContract = (t) => t.kind !== 'class' && contractOf(t).length > 0;

/** Each interface's name with the names of the members it asks for, to compare a later version with. */
export const contractsOf = (types) => Object.fromEntries(types.filter(isContract).map((t) => [t.name, contractOf(t).map((m) => m.name)]));

/** What the three checks need from one product file the change touched: { file, language, types, added, before }. */
export function recordInterfaces(ctx, { file, language, types, added, before }) {
  for (const t of types.filter(isContract)) {
    if (before?.[t.name] && WIDENED.has(language)) recordWidened(ctx, { file, language, type: t, added, had: before[t.name] });
    const shaped = t.kind !== 'interface' || t.members.some((m) => m.kind === 'method');
    if (SPECULATIVE.has(language) && shaped && inAdded(added, t.line)) ctx.shapes.speculative.push({ file, language, name: t.name, line: t.line });
  }
  for (const t of types.filter((x) => x.kind !== 'interface')) {
    for (const m of t.members.filter((x) => x.kind === 'method' && STUB.has(x.body) && inAdded(added, x.line))) ctx.shapes.stubs.push({ file, bases: t.bases, name: m.name });
  }
}

/** The three checks, against the repository's files. index is type-index.mjs's typeIndex; familyOf names a file's family. */
export async function scoreInterfaces(ctx, index, familyOf) {
  await scoreWidened(ctx, index, familyOf);
  for (const s of ctx.shapes.speculative) {
    const n = await index.implementers(s.name, familyOf(s.file), s.file);
    if (n <= 1) report(ctx, { rule: 'speculative-interface', file: s.file, line: s.line, name: s.name, value: n, limit: 2 }, s.language);
  }
  await scoreSurfaces(ctx, index, familyOf);
}

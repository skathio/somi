// quality/python-coupling.mjs: cycle and cycle-grown for Python (Pylint R0401), as coupling.mjs has them for JavaScript and TypeScript.
// A change may not add an import that closes a loop between modules that did not reach each other before; one that only adds an edge
// inside a loop that was already there is cycle-grown. Only imports that run when a module loads count: one in a function body or
// under `if TYPE_CHECKING:` is left out, as a type-only import is in JavaScript. An absolute import is matched against the end of a
// file's path, as for unused-export, and one that matches more than one file is not followed, so a common module name cannot make a
// loop that is not there. Modules are parsed only as the search for a loop reaches them. A new import is also held to the folders
// quality.forbid_imports names, as in JavaScript.

import { scoreForbidden } from './coupling.mjs';
import { report } from './findings.mjs';
import { languageOf } from './parse.mjs';
import { pathBetween, version } from './python-graph.mjs';

/**
 * cycle and cycle-grown on the Python product modules the change touched. texts is the repository's scored files after the change;
 * ctx.before holds what the touched and deleted files were.
 */
export async function scorePythonCoupling(ctx, texts) {
  const { touched, deleted } = ctx.pyCoupling;
  const python = (map) => new Map([...map].filter(([file]) => languageOf(file) === 'python'));
  const after = python(texts);
  const old = python(after);
  for (const file of [...touched, ...deleted]) { if (ctx.before.has(file)) old.set(file, ctx.before.get(file)); else old.delete(file); }
  const [now, was] = [version(after), version(old)];
  for (const file of touched.filter((f) => after.has(f))) {
    const had = new Set(await was(file));
    const fresh = (await now(file)).filter((t) => !had.has(t));
    for (const target of fresh) scoreForbidden(ctx, file, { to: target });
    for (const target of fresh.filter((t) => !ctx.isTest(t))) await scoreLoop(ctx, { file, target, now, was });
  }
}

// cycle when a new import from `file` to `target` closes a loop, or cycle-grown when the two reached each other before the change.
async function scoreLoop(ctx, { file, target, now, was }) {
  const loop = await pathBetween(now, target, file, ctx.isTest);
  if (!loop) return;
  const tangled = (await pathBetween(was, target, file, ctx.isTest)) && (await pathBetween(was, file, target, ctx.isTest));
  report(ctx, { rule: tangled ? 'cycle-grown' : 'cycle', file, line: 1, value: loop.length, limit: 0, reason: [file, ...loop].join(' -> ') }, 'python');
}

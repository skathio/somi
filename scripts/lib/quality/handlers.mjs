// quality/handlers.mjs: four rules on how added code throws and catches.
// - throw-literal (ESLint no-throw-literal, Sonar S3696), JavaScript and TypeScript: a throw of a literal (a string, number, template,
//   null, undefined, boolean, array or object) in place of an error object, which carries no stack.
// - broad-catch (Ruff BLE001, Sonar S2221), Python, C# and C++, in broad-catch.mjs.
// - rethrow-loses-stack (CA2200, Sonar S3445), C#: `throw ex;` of the caught exception, which resets its stack where `throw;` keeps it.
// - lost-cause (Ruff B904, ESLint preserve-caught-error), Python, JavaScript and TypeScript, in lost-cause.mjs.

import { csDeclaration, scoreBroadCatches } from './broad-catch.mjs';
import { inAdded } from './findings.mjs';
import { scorePythonCauses, scoreScriptCauses } from './lost-cause.mjs';
import { descendants, field, flag, lineOf, own } from './nodes.mjs';

const NOT_SCRIPT = new Set(['python', 'c-sharp', 'cpp']);
const LITERALS = new Set(['string', 'number', 'true', 'false', 'object', 'template_string', 'null', 'undefined', 'array']);

function scoreThrowLiterals(ctx, { file, tree, added }) {
  for (const t of descendants(tree.rootNode, new Set(['throw_statement']))) {
    const value = t.namedChildren.find((c) => c.type !== 'comment');
    if (inAdded(added, lineOf(t)) && LITERALS.has(value?.type)) flag(ctx, file, t, 'throw-literal');
  }
}

// `throw ex;` of the name the catch declared, outside a lambda or local function, unless the code assigned that name a new value.
function scoreRethrows(ctx, { file, tree, added }) {
  for (const clause of descendants(tree.rootNode, new Set(['catch_clause']))) {
    const name = csDeclaration(clause) && field(csDeclaration(clause), 'name')?.text;
    const body = field(clause, 'body');
    if (!name || !body || own(body, ['assignment_expression']).some((a) => field(a, 'left')?.text === name)) continue;
    for (const t of own(body, ['throw_statement'])) {
      const thrown = t.namedChildren.filter((c) => c.type !== 'comment');
      if (thrown.length === 1 && thrown[0].type === 'identifier' && thrown[0].text === name && inAdded(added, lineOf(t))) flag(ctx, file, t, 'rethrow-loses-stack');
    }
  }
}

/** The four rules on one file the change touched. throw-literal and broad-catch hold product code only. */
export function scoreHandlers(ctx, { file, tree, added, language, test }) {
  const script = !NOT_SCRIPT.has(language);
  if (script && !test) scoreThrowLiterals(ctx, { file, tree, added });
  if (!script && !test) scoreBroadCatches(ctx, { file, tree, added, language });
  if (language === 'c-sharp') scoreRethrows(ctx, { file, tree, added });
  if (language === 'python') scorePythonCauses(ctx, { file, tree, added });
  if (script) scoreScriptCauses(ctx, { file, tree, added });
}

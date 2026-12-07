// quality/unused.mjs: names added code declares and nothing reads. Each count is the loose one slop.mjs uses for unused-binding: every
// name of the same text counts as a use, so a name is unused only when it is the declaration alone.
// - unused-import (Sonar S1128), JavaScript and TypeScript product code, in unused-imports.mjs.
// - unused-binding (Ruff's unused-variable, Sonar S1481), Python and C#: a local assigned and never read. A leading _, a tuple target, a global or
//   nonlocal name, a function that calls locals(), and a C# using declaration, kept for its lifetime, are left out.
// - unused-private-member (Sonar S1068 and S1144, ESLint no-unused-private-class-members), in private-members.mjs.

import { inAdded } from './findings.mjs';
import { SCOPES, descendants, field, flag, lineOf } from './nodes.mjs';
import { scorePrivateMembers } from './private-members.mjs';
import { counted, scoreImports } from './unused-imports.mjs';

// The names a Python function assigns itself, not those of a function nested in it, with those it declares global or nonlocal.
function pythonAssigned(fn) {
  const body = field(fn, 'body');
  const declared = new Set(descendants(body, new Set(['global_statement', 'nonlocal_statement']), SCOPES).flatMap((s) => s.namedChildren.map((c) => c.text)));
  const assignments = descendants(body, new Set(['assignment']), SCOPES).filter((a) => field(a, 'right'));
  return assignments.map((a) => field(a, 'left')).filter((id) => id?.type === 'identifier' && !declared.has(id.text));
}

// C#'s locals: each declarator of a local declaration that is not a using declaration.
const csharpAssigned = (fn) => descendants(fn, new Set(['local_declaration_statement']), SCOPES)
  .filter((s) => !s.children.some((c) => c.type === 'using'))
  .flatMap((s) => descendants(s, new Set(['variable_declarator'])).map((d) => field(d, 'name')).filter((id) => id?.type === 'identifier'));

const BINDINGS = {
  python: { functions: new Set(['function_definition']), assigned: pythonAssigned },
  'c-sharp': { functions: new Set(['method_declaration', 'constructor_declaration', 'local_function_statement', 'accessor_declaration', 'operator_declaration']), assigned: csharpAssigned },
};

function scoreBindings(ctx, { file, tree, added, language }) {
  const { functions, assigned } = BINDINGS[language];
  for (const fn of descendants(tree.rootNode, functions)) {
    const reads = counted(fn, new Set(['identifier']));
    if (language === 'python' && reads.has('locals')) continue;
    for (const id of assigned(fn)) {
      if (!id.text.startsWith('_') && reads.get(id.text) === 1 && inAdded(added, lineOf(id))) flag(ctx, file, id, 'unused-binding');
    }
  }
}

/** The unused-name rules on one file the change touched. JavaScript's own unused bindings are slop.mjs's. */
export function scoreUnused(ctx, { file, tree, added, language, test }) {
  const script = language !== 'python' && language !== 'c-sharp';
  if (script && !test) scoreImports(ctx, { file, tree, added });
  if (!script) scoreBindings(ctx, { file, tree, added, language });
  scorePrivateMembers(ctx, { file, tree, added, language });
}

// quality/added-code.mjs: the presence rules on what a change added to one parsed code file, beyond slop.mjs's and python.mjs's: how it
// branches and flows (branches.mjs, flow.mjs), how it throws and catches (handlers.mjs), what it declares (declarations.mjs) and what it
// declares and never uses (unused.mjs), its expressions (expressions.mjs), its tests (test-rules.mjs), the comments above its functions
// (trivial-comment.mjs), C#'s async void (async-void.mjs), the rules written as queries (queries.mjs) and module-level state a function
// writes (module-state.mjs), then the research's follow-ups that read one file (follow-ups.mjs). Each fires only on what the change added, so
// old code is not failed on a change that passes it by.
// findings.mjs decides which of them fail.

import { scoreAsyncVoid } from './async-void.mjs';
import { scoreBranches } from './branches.mjs';
import { scoreDeclarations } from './declarations.mjs';
import { scoreExpressions } from './expressions.mjs';
import { scoreFlow } from './flow.mjs';
import { scoreFollowUps } from './follow-ups.mjs';
import { scoreHandlers } from './handlers.mjs';
import { scoreModuleState } from './module-state.mjs';
import { scoreQueries } from './queries.mjs';
import { scoreTestRules } from './test-rules.mjs';
import { scoreTrivialComments } from './trivial-comment.mjs';
import { scoreUnused } from './unused.mjs';

/** Every rule above on one file: { file, tree, added, language, test, units }, where units are the file's functions from unitsOf. */
export async function scoreAddedCode(ctx, args) {
  scoreBranches(ctx, args);
  scoreFlow(ctx, args);
  scoreHandlers(ctx, args);
  scoreExpressions(ctx, args);
  // The rest read node types of the grammars they were written for, some of which C++ shares with a meaning of its own.
  if (args.language === 'cpp') return;
  scoreDeclarations(ctx, args);
  scoreUnused(ctx, args);
  scoreTestRules(ctx, args);
  scoreTrivialComments(ctx, args);
  scoreModuleState(ctx, args);
  if (args.language === 'c-sharp') scoreAsyncVoid(ctx, args);
  await scoreQueries(ctx, args);
  await scoreFollowUps(ctx, args);
}

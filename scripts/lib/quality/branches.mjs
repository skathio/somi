// quality/branches.mjs: identical-branches (Sonar S1871, S3923 and S1862; ESLint no-dupe-else-if and no-duplicate-case), in
// JavaScript, TypeScript, Python, C# and C++. In one if/else-if chain, switch or match it reports:
// - the same condition tested twice, compared with whitespace removed;
// - two branches with the same body, when the later spans two lines or more (SonarJS's exception for one-line bodies);
// - every branch with the same body, which makes the test pointless whatever the length.
// Bodies are compared by their tokens, comments left out. The arms are read by branch-arms.mjs for an if/else-if chain and by
// switch-arms.mjs for a switch or match. An empty arm falls through to the next, so it is not compared, and nor is an arm that only
// says `pass`. In C# and C++, two arms with a preprocessor directive between them are built for different targets and cannot be merged, so
// they are not compared either (the audit of 2026-12-17: Int128, Half and BigInteger each under its own #if).

import { ifArms, isHead } from './branch-arms.mjs';
import { overlaps } from './findings.mjs';
import { descendants, endOf, flag, lineOf, tokens } from './nodes.mjs';
import { switchArms } from './switch-arms.mjs';

const CONSTRUCTS = new Set(['if_statement', 'switch_statement', 'match_statement']);

const DIRECTIVE = /^[ \t]*#[ \t]*(if|ifdef|ifndef|elif|else|endif)\b/;

const lines = (a) => endOf(a.body.at(-1)) - lineOf(a.body[0]) + 1;
const touched = (added, ...arms) => arms.some((a) => overlaps(added, lineOf(a.at), a.last));
const compared = (a) => a.body.length > 0 && !a.body.every((s) => s.type === 'pass_statement');

function scoreConstruct(ctx, { file, added, split }, { arms, otherwise }) {
  for (const [i, a] of arms.entries()) {
    const twice = a.test !== null && arms.slice(0, i).find((b) => b.test === a.test);
    if (twice && touched(added, twice, a)) flag(ctx, file, a.at, 'identical-branches');
  }
  const all = [...arms, ...(otherwise ? [otherwise] : [])].filter(compared).map((a) => ({ ...a, key: tokens(a.body) }));
  if (all.length < 2) return;
  if (all.every((a) => a.key === all[0].key)) scoreAllAlike(ctx, { file, added, split }, all);
  else scoreTwins(ctx, { file, added, split }, all);
}

// Every arm with the same body, which makes the test pointless.
function scoreAllAlike(ctx, { file, added, split }, all) {
  if (touched(added, ...all) && !split(all[0], all.at(-1))) flag(ctx, file, all[0].at, 'identical-branches');
}

// An arm of two lines or more whose body an earlier arm already has.
function scoreTwins(ctx, { file, added, split }, all) {
  for (const [i, a] of all.entries()) {
    const twin = lines(a) >= 2 && all.slice(0, i).find((b) => b.key === a.key && !split(b, a));
    if (twin && touched(added, twin, a)) flag(ctx, file, a.at, 'identical-branches');
  }
}

// Whether a C# or C++ preprocessor directive sits between an earlier arm's end and a later arm's start. The file as written is read, since a
// file whose #if splits a statement is parsed with its directives blanked (csharp-preprocess.mjs).
function splitter(ctx, file, tree, language) {
  if (language !== 'c-sharp' && language !== 'cpp') return () => false;
  const text = (ctx.after?.get(file) ?? tree.rootNode.text).split('\n');
  return (before, after) => text.slice(before.last, lineOf(after.at) - 1).some((l) => DIRECTIVE.test(l));
}

/** identical-branches on one file the change touched. */
export function scoreBranches(ctx, { file, tree, added, language }) {
  const split = splitter(ctx, file, tree, language);
  for (const node of descendants(tree.rootNode, CONSTRUCTS)) {
    if (node.type !== 'if_statement') scoreConstruct(ctx, { file, added, split }, switchArms(node));
    else if (isHead(node)) scoreConstruct(ctx, { file, added, split }, ifArms(node));
  }
}

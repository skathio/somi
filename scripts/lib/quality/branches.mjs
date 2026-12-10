// quality/branches.mjs: identical-branches (Sonar S1871, S3923 and S1862; ESLint no-dupe-else-if and no-duplicate-case), in
// JavaScript, TypeScript, Python and C#. In one if/else-if chain, switch or match it reports:
// - the same condition tested twice, compared with whitespace removed;
// - two branches with the same body, when the later spans two lines or more (SonarJS's exception for one-line bodies);
// - every branch with the same body, which makes the test pointless whatever the length.
// Bodies are compared by their tokens, comments left out. The arms are read by branch-arms.mjs for an if/else-if chain and by
// switch-arms.mjs for a switch or match. An empty arm falls through to the next, so it is not compared.

import { ifArms, isHead } from './branch-arms.mjs';
import { overlaps } from './findings.mjs';
import { descendants, endOf, flag, lineOf, tokens } from './nodes.mjs';
import { switchArms } from './switch-arms.mjs';

const CONSTRUCTS = new Set(['if_statement', 'switch_statement', 'match_statement']);

const lines = (a) => endOf(a.body.at(-1)) - lineOf(a.body[0]) + 1;
const touched = (added, ...arms) => arms.some((a) => overlaps(added, lineOf(a.at), a.last));

function scoreConstruct(ctx, { file, added }, { arms, otherwise }) {
  for (const [i, a] of arms.entries()) {
    const twice = a.test !== null && arms.slice(0, i).find((b) => b.test === a.test);
    if (twice && touched(added, twice, a)) flag(ctx, file, a.at, 'identical-branches');
  }
  const all = [...arms, ...(otherwise ? [otherwise] : [])].filter((a) => a.body.length > 0).map((a) => ({ ...a, key: tokens(a.body) }));
  if (all.length < 2) return;
  if (all.every((a) => a.key === all[0].key)) {
    if (touched(added, ...all)) flag(ctx, file, all[0].at, 'identical-branches');
    return;
  }
  for (const [i, a] of all.entries()) {
    const twin = lines(a) >= 2 && all.slice(0, i).find((b) => b.key === a.key);
    if (twin && touched(added, twin, a)) flag(ctx, file, a.at, 'identical-branches');
  }
}

/** identical-branches on one file the change touched. */
export function scoreBranches(ctx, { file, tree, added }) {
  for (const node of descendants(tree.rootNode, CONSTRUCTS)) {
    if (node.type !== 'if_statement') scoreConstruct(ctx, { file, added }, switchArms(node));
    else if (isHead(node)) scoreConstruct(ctx, { file, added }, ifArms(node));
  }
}

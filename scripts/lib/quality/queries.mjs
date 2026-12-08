// quality/queries.mjs: presence rules written as tree-sitter queries, one table for every grammar, in place of a hand-written walk per
// rule. A row names its grammar, its rule, whether it holds product code, test code or both, and a pattern whose @hit capture is the
// finding. A row may also name a pattern that, found anywhere in the file, leaves the file out. Each query runs once per tree, and only
// a hit on a line the change added is reported. A grammar update that renames a node makes its pattern throw when it is compiled,
// which the tests do for every row, so a rule cannot silently match nothing.
// - console, C#: Console.Write or Console.WriteLine in product code (Sonar S106), outside a program that declares Main, where the
//   console is how it talks.
// - trivial-assertion, C#: Assert.IsTrue(true), which cannot fail (Sonar S2701's case of a literal in an assertion).

import { inAdded } from './findings.mjs';
import { flag, lineOf } from './nodes.mjs';
import { compiledQuery } from './parse.mjs';

export const QUERIES = Object.freeze([
  {
    language: 'c-sharp', rule: 'console', where: 'product',
    pattern: '((invocation_expression function: (member_access_expression) @callee) @hit (#match? @callee "^(global::)?(System\\\\.)?Console\\\\.Write(Line)?$"))',
    unless: '((method_declaration name: (identifier) @name) (#eq? @name "Main"))',
  },
  {
    language: 'c-sharp', rule: 'trivial-assertion', where: 'test',
    pattern: '((invocation_expression function: (member_access_expression) @callee arguments: (argument_list . (argument (boolean_literal) @value) .)) @hit (#eq? @callee "Assert.IsTrue") (#eq? @value "true"))',
  },
]);

const applies = (row, { language, test }) => row.language === language && (row.where === 'any' || (row.where === 'test') === test);

/** Every row of the table on one code file the change touched: { file, tree, added, language, test }. */
export async function scoreQueries(ctx, args) {
  const { file, tree, added } = args;
  for (const row of QUERIES.filter((r) => applies(r, args))) {
    if (row.unless && (await compiledQuery(row.language, row.unless)).matches(tree.rootNode).length > 0) continue;
    const hits = (await compiledQuery(row.language, row.pattern)).captures(tree.rootNode).filter((c) => c.name === 'hit');
    for (const { node } of hits) if (inAdded(added, lineOf(node))) flag(ctx, file, node, row.rule);
  }
}

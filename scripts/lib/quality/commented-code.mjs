// quality/commented-code.mjs: commented-out-code (Sonar S125, Ruff ERA001), for comments.mjs: a block of comments whose text is program
// code. Comments on consecutive lines are one block. Its markers are stripped and the text is parsed with the file's own grammar: it is
// code when it parses without an error, holds a statement that does something (a declaration, an assignment, a call, a return, an if,
// a loop or an import), and is two lines or more, or one line that ends in ; ) or :. So a bare name, a bare string, prose, and a
// JavaScript label (note: x) are not code. Doc comments, directives and a block that opens with an example prefix (e.g., for example,
// example:) are skipped.

import { overlaps } from './findings.mjs';
import { flag, lineOf, endOf } from './nodes.mjs';
import { parseSource } from './parse.mjs';
import { isDirective } from './suppressions.mjs';

const MARKER = /^\s*(\/\/+|\/\*+|\*+\/?|#+)?\s?/;
const EXAMPLE = /^(e\.g\.|for example|example:)/i;
// One parse per added block, so a block is not parsed past this size: the cost of a change's comments stays bounded.
const MAX_BLOCK = 4000;
const CODE = new Set(['lexical_declaration', 'variable_declaration', 'function_declaration', 'class_declaration', 'import_statement', 'export_statement', 'return_statement',
  'if_statement', 'for_statement', 'for_in_statement', 'while_statement', 'do_statement', 'import_from_statement', 'function_definition', 'class_definition',
  'local_declaration_statement', 'foreach_statement', 'using_directive']);
const ACTIONS = new Set(['assignment_expression', 'augmented_assignment_expression', 'call_expression', 'await_expression', 'augmented_assignment', 'call', 'invocation_expression']);

// C++'s own statements. Prose such as `see below;` reads as a declaration of `below`, so a declaration is code only when it gives a value
// or its type is one that no plain word is.
const CPP_CODE = new Set(['switch_statement', 'for_range_loop', 'try_statement', 'class_specifier', 'struct_specifier', 'namespace_definition', 'template_declaration', 'using_declaration', 'alias_declaration', 'preproc_include']);
const CPP_TYPES = new Set(['primitive_type', 'sized_type_specifier', 'qualified_identifier', 'template_type', 'placeholder_type_specifier']);
const isCppDeclaration = (s) => s.type === 'declaration' && (CPP_TYPES.has(s.childForFieldName('type')?.type) || s.namedChildren.some((c) => c.type === 'init_declarator'));

/** A comment's lines with their markers taken off. */
const textLines = (comment) => comment.text.replace(/\*\/$/, '').split('\n').map((l) => l.replace(MARKER, ''));

// A statement that does something. A Python annotation with no value (Note: x) is not one.
function isCode(statement) {
  if (CODE.has(statement.type) || CPP_CODE.has(statement.type) || isCppDeclaration(statement)) return true;
  if (statement.type !== 'expression_statement') return false;
  const inner = statement.namedChildren[0];
  return ACTIONS.has(inner?.type) || (inner?.type === 'assignment' && inner.childForFieldName('right') !== null);
}

// The top-level statements of a parse, C#'s own top-level statements unwrapped.
const topLevel = (root) => root.namedChildren.flatMap((c) => (c.type === 'global_statement' ? c.namedChildren : [c])).filter((c) => c.type !== 'comment');

// A C++ block that opens with a heading, such as `Examples:` or `Usage:`, shows code rather than leaving it out. The heading reads as a label.
const isShown = (language, statements) => language === 'cpp' && statements[0]?.type === 'labeled_statement';

function holdsCode({ tree, language }) {
  if (tree.rootNode.hasError) return false;
  const statements = topLevel(tree.rootNode);
  return !isShown(language, statements) && statements.some(isCode);
}

async function parsesAsCode(file, text) {
  const lines = text.split('\n').filter((l) => l.trim() !== '');
  const single = lines.length === 1 && /[;):]$/.test(lines[0].trim());
  if ((lines.length < 2 && !single) || text.length > MAX_BLOCK) return false;
  // An #include is only whole with the end of its line.
  const parsed = await parseSource(file, `${text}\n`);
  try { return Boolean(parsed?.tree) && holdsCode(parsed); } finally { parsed?.tree?.delete(); }
}

const dedent = (lines) => {
  const indent = Math.min(...lines.filter((l) => l.trim() !== '').map((l) => l.match(/^\s*/)[0].length));
  return lines.map((l) => l.slice(indent)).join('\n');
};

/** commented-out-code on the blocks of comments of one product file the change touched, as comments.mjs groups them. */
export async function scoreCommentedCode(ctx, file, blocks, added) {
  for (const block of blocks) {
    if (!overlaps(added, lineOf(block[0]), endOf(block.at(-1))) || block.some((c) => isDirective(c.text))) continue;
    const text = dedent(block.flatMap(textLines));
    if (!EXAMPLE.test(text.trim()) && (await parsesAsCode(file, text))) flag(ctx, file, block[0], 'commented-out-code');
  }
}

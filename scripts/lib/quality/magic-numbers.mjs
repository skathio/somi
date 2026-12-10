// quality/magic-numbers.mjs: magic-number, in its narrow form (Sonar S109), in JavaScript, TypeScript, Python and C#: a number written
// out inside a function that equals a named constant of the same file, so the name was there to use. The constants are a module-level
// const in JavaScript and TypeScript, a module-level upper-case name in Python and a const field in C#. 0, 1, -1 and 2 are left out, as
// everyone writes them. Test files are left out too: a test writes literal data on purpose, and the calibration measured product files only.

import { inAdded, report } from './findings.mjs';
import { SCOPES, descendants, field, lineOf } from './nodes.mjs';

const NUMBERS = new Set(['number', 'integer', 'float', 'integer_literal', 'real_literal']);
const COMMON = new Set([0, 1, -1, 2]);
const UPPER = /^[A-Z][A-Z0-9_]*$/;

// A literal's value, its digit separators and C#'s type suffix left out, or null for one that is not a finite number.
function valueOf(node) {
  const text = node.text.replace(/_/g, '').replace(/(?<=[0-9.])[mMfFdDlLuU]+$/, '');
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

const numberValue = (node) => (node && NUMBERS.has(node.type) ? valueOf(node) : null);

// [name, value] of one top-level declaration that names a number, or nothing.
function moduleConstants(node) {
  const statement = node.type === 'export_statement' ? field(node, 'declaration') : node;
  if (statement?.type === 'lexical_declaration' && field(statement, 'kind')?.text === 'const') {
    return statement.namedChildren.filter((d) => d.type === 'variable_declarator').map((d) => [field(d, 'name')?.text, numberValue(field(d, 'value'))]);
  }
  const assignment = statement?.type === 'expression_statement' ? statement.namedChildren[0] : null;
  if (assignment?.type === 'assignment' && UPPER.test(field(assignment, 'left')?.text ?? '')) return [[field(assignment, 'left').text, numberValue(field(assignment, 'right'))]];
  return [];
}

// A C# const field anywhere in the file: const int Limit = 50;
function constFields(root) {
  const fields = descendants(root, new Set(['field_declaration'])).filter((f) => f.namedChildren.some((c) => c.type === 'modifier' && c.text === 'const'));
  return fields.flatMap((f) => descendants(f, new Set(['variable_declarator'])).map((d) => [field(d, 'name')?.text, numberValue(d.namedChildren.at(-1))]));
}

/** Each value a named constant of the file holds, with the constant's name. */
function namedValues(root) {
  const pairs = [...root.namedChildren.flatMap(moduleConstants), ...constFields(root)];
  return new Map(pairs.filter(([name, value]) => name && value !== null && !COMMON.has(value)).map(([name, value]) => [value, name]).reverse());
}

const inFunction = (node) => { for (let p = node.parent; p; p = p.parent) if (SCOPES.has(p.type)) return true; return false; };

/** magic-number on one product code file the change touched: { file, tree, added, test }. */
export function scoreMagicNumbers(ctx, { file, tree, added, test = false }) {
  if (test) return;
  const named = namedValues(tree.rootNode);
  if (named.size === 0) return;
  for (const literal of descendants(tree.rootNode, NUMBERS)) {
    const name = named.get(valueOf(literal));
    if (name && inAdded(added, lineOf(literal)) && inFunction(literal)) report(ctx, { rule: 'magic-number', file, line: lineOf(literal), name, value: 1, limit: 0 });
  }
}

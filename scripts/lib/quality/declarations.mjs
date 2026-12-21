// quality/declarations.mjs: three rules on what added code declares.
// - mutable-default (Ruff B006, Pylint W0102), Python: a parameter whose default is a list, dict or set, which every call then shares.
// - explicit-any (typescript-eslint no-explicit-any, Sonar S4204), TypeScript product code: any written as a type. A cast to any is
//   unsafe-cast's, so it is not counted twice; any at the type level and in a .d.ts file are left out.
// - non-null-assertion (typescript-eslint no-non-null-assertion, Sonar S2966), TypeScript product code: the postfix ! that tells the
//   checker a value is there.

import { inAdded } from './findings.mjs';
import { descendants, field, flag, lineOf } from './nodes.mjs';

const MUTABLE = new Set(['list', 'dictionary', 'set', 'list_comprehension', 'dictionary_comprehension', 'set_comprehension']);
const MUTABLE_CALL = /^(list|dict|set)$/;
const CASTS = new Set(['as_expression', 'type_assertion', 'satisfies_expression']);

function scoreMutableDefaults(ctx, { file, tree, added }) {
  for (const p of descendants(tree.rootNode, new Set(['default_parameter', 'typed_default_parameter']))) {
    const value = field(p, 'value');
    const mutable = MUTABLE.has(value?.type) || (value?.type === 'call' && MUTABLE_CALL.test(field(value, 'function')?.text ?? ''));
    if (mutable && inAdded(added, lineOf(p))) flag(ctx, file, p, 'mutable-default');
  }
}

// any at the type level, where unknown does not do the same job: in the extends clause of a conditional type (T extends any, T extends
// (...args: any[]) => any) and in a type parameter's constraint. The audit of 2026-12-17 found these were its false fires.
function typeLevel(node) {
  for (let child = node, p = node.parent; p; child = p, p = p.parent) {
    if (p.type === 'constraint') return true;
    if (p.type === 'conditional_type' && field(p, 'right')?.startIndex === child.startIndex) return true;
  }
  return false;
}

// A cast holds its type directly (x as any) or in type arguments (<any>x).
const inCast = (node) => CASTS.has(node.parent?.type) || (node.parent?.type === 'type_arguments' && node.parent.parent?.type === 'type_assertion');

function scoreTypeEscapes(ctx, { file, tree, added }) {
  for (const n of descendants(tree.rootNode, new Set(['predefined_type', 'non_null_expression']))) {
    if (!inAdded(added, lineOf(n))) continue;
    if (n.type === 'non_null_expression') flag(ctx, file, n, 'non-null-assertion');
    else if (n.text === 'any' && !inCast(n) && !typeLevel(n)) flag(ctx, file, n, 'explicit-any');
  }
}

/** The three rules on one product file the change touched. */
export function scoreDeclarations(ctx, { file, tree, added, language, test }) {
  if (test) return;
  if (language === 'python') scoreMutableDefaults(ctx, { file, tree, added });
  // A declaration file describes code it cannot change, often a JavaScript library's any, so it is not held to explicit-any.
  if ((language === 'typescript' || language === 'tsx') && !file.endsWith('.d.ts')) scoreTypeEscapes(ctx, { file, tree, added });
}

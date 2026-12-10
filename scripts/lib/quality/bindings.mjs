// quality/bindings.mjs: the names one scope declares itself, for the rules on declared names (short-names.mjs, sibling-names.mjs) and
// on what a function writes (query-writes.mjs). A scope is the file or one function. A name is a parameter of the function or a local
// it declares: a JavaScript, TypeScript or C# variable declarator, or a Python name it assigns, counted at its first assignment. A
// name declared in a function nested inside belongs to that function, and a destructured name is not read.

import { SCOPES, descendants, field } from './nodes.mjs';

const DECLARATORS = new Set(['variable_declarator', 'assignment']);
const PARAMETER_NAMES = ['name', 'pattern', 'left'];

// The identifier a parameter declares: itself, its name, pattern or left side, or the name a rest parameter holds.
function parameterName(p) {
  const named = PARAMETER_NAMES.map((f) => field(p, f)).find(Boolean) ?? p.namedChildren.find((c) => c.type === 'identifier');
  return p.type === 'identifier' ? p : named;
}

const declared = (d) => field(d, d.type === 'assignment' ? 'left' : 'name');

/** Every scope of a tree: the file, then each function in it. */
export const scopesOf = (tree) => [tree.rootNode, ...descendants(tree.rootNode, SCOPES)];

/** [{ node, param }] for each name `scope` declares itself, where node is the name's identifier, in the order they are written. */
export function declaredIn(scope) {
  const params = field(scope, 'parameters') ?? field(scope, 'parameter');
  const fromParams = params?.type === 'identifier' ? [params] : (params?.namedChildren ?? []).map(parameterName);
  const locals = descendants(scope, DECLARATORS, SCOPES).map(declared);
  const seen = new Set();
  const first = (node) => node?.type === 'identifier' && !seen.has(node.text) && seen.add(node.text);
  return [...fromParams.filter(first).map((node) => ({ node, param: true })), ...locals.filter(first).map((node) => ({ node, param: false }))];
}

// quality/member-shapes.mjs: what class-model.mjs records of a method: what its body does, and how many parameters it takes.

import { field, statements } from './nodes.mjs';

const THROWS = new Set(['throw_statement', 'raise_statement']);
const BLOCKS = new Set(['statement_block', 'block']);
const SKIP = new Set(['comment', 'positional_separator', 'keyword_separator']);
const OPTIONAL = new Set(['assignment_pattern', 'optional_parameter', 'default_parameter', 'typed_default_parameter']);
const REST = new Set(['rest_pattern', 'list_splat_pattern', 'dictionary_splat_pattern']);

const has = (node, token) => node.children.some((c) => c.type === token);
// A comment in the body, or, in Python, where the grammar puts a comment before the first statement, just ahead of the body.
const explained = (body) => body.namedChildren.some((c) => c.type === 'comment') || body.previousNamedSibling?.type === 'comment';

/**
 * What a function body does: abstract when there is none, empty, documented when it is empty but for a comment that says why, as a
 * deliberate no-op does, throws when its one statement throws, or works.
 */
export function bodyKind(body) {
  if (!body) return 'abstract';
  if (body.type === 'arrow_expression_clause') return body.namedChildren[0]?.type === 'throw_expression' ? 'throws' : 'works';
  if (!BLOCKS.has(body.type)) return 'works';
  const list = statements(body).filter((s, i) => !(s.type === 'pass_statement' || (s.type === 'expression_statement' && (s.text === '...' || (i === 0 && s.namedChildren[0]?.type === 'string')))));
  if (list.length === 0) return explained(body) ? 'documented' : 'empty';
  return list.length === 1 && THROWS.has(list[0].type) ? 'throws' : 'works';
}

const isRest = (c) => REST.has(c.type) || REST.has(c.namedChildren[0]?.type) || c.children.some((x) => x.type === 'params');

/** { required, total, rest } of a parameter list. A method's self or cls is not one, and a rest parameter takes any number. */
export function paramsOf(node) {
  if (!node) return { required: 0, total: 0, rest: false };
  let list = node.namedChildren.filter((c) => !SKIP.has(c.type));
  if (node.type === 'parameters' && /^(self|cls)$/.test(list[0]?.text ?? '')) list = list.slice(1);
  const rest = has(node, 'params') || list.some(isRest);
  const fixed = node.type === 'parameter_list' ? list.filter((c) => c.type === 'parameter') : list.filter((c) => !isRest(c));
  const optional = (c) => OPTIONAL.has(c.type) || Boolean(field(c, 'value'));
  return { required: fixed.filter((c) => !optional(c)).length, total: fixed.length, rest };
}

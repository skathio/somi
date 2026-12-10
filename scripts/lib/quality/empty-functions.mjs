// quality/empty-functions.mjs: empty-function (Sonar S1186 and S3717, ESLint no-empty-function), product code: a named function whose body
// is empty and says nothing, or only says it is not implemented. A comment in the body is the why. Python's abstractmethod and overload,
// and C#'s virtual, override, abstract and partial methods, are empty by design.

import { inAdded } from './findings.mjs';
import { descendants, field, flag, lineOf, statements } from './nodes.mjs';

const SCRIPT_FUNCTIONS = new Set(['function_declaration', 'generator_function_declaration', 'method_definition', 'arrow_function', 'function_expression', 'function']);
const ASSIGNED = new Set(['arrow_function', 'function_expression', 'function']);
const CS_DESIGNED_EMPTY = new Set(['virtual', 'override', 'abstract', 'partial']);
const PY_DESIGNED_EMPTY = /^@(\w+\.)*(abstractmethod|overload)\b/m;

const isEllipsis = (n) => n.type === 'expression_statement' && n.namedChildCount === 1 && n.namedChildren[0].type === 'ellipsis';
// The body only raises or throws the language's not-implemented error.
function notImplemented(body) {
  const only = body.namedChildren.length === 1 ? body.namedChildren[0] : null;
  const thrown = only?.namedChildren[0];
  if (only?.type === 'raise_statement') return /^NotImplementedError\b/.test(thrown?.text ?? '');
  return only?.type === 'throw_statement' && thrown?.type === 'object_creation_expression' && /^(System\.)?NotImplementedException$/.test(field(thrown, 'type')?.text ?? '');
}

// A TypeScript constructor whose parameters declare fields does its work in its signature.
const declaresFields = (fn) => statements(field(fn, 'parameters')).some((p) => p.namedChildren.some((c) => c.type === 'accessibility_modifier' || c.text === 'readonly'));

function scriptEmpty(fn) {
  if (ASSIGNED.has(fn.type) && fn.parent?.type !== 'variable_declarator') return false;
  const body = field(fn, 'body');
  return body?.type === 'statement_block' && body.namedChildren.length === 0 && !(field(fn, 'name')?.text === 'constructor' && declaresFields(fn));
}

function pythonEmpty(fn) {
  const decorators = fn.parent?.type === 'decorated_definition' ? fn.parent.text : '';
  const body = field(fn, 'body');
  if (!body || PY_DESIGNED_EMPTY.test(decorators)) return false;
  return body.namedChildren.every((c) => c.type === 'pass_statement' || isEllipsis(c)) || notImplemented(body);
}

function csharpEmpty(fn) {
  const body = field(fn, 'body');
  if (body?.type !== 'block' || fn.namedChildren.some((c) => c.type === 'modifier' && CS_DESIGNED_EMPTY.has(c.text))) return false;
  return body.namedChildren.length === 0 || notImplemented(body);
}

const EMPTY = {
  python: [new Set(['function_definition']), pythonEmpty],
  'c-sharp': [new Set(['method_declaration']), csharpEmpty],
};

/** empty-function on one product file the change touched: { file, tree, added, language }. */
export function scoreEmptyFunctions(ctx, { file, tree, added, language }) {
  const [types, isEmpty] = EMPTY[language] ?? [SCRIPT_FUNCTIONS, scriptEmpty];
  for (const fn of descendants(tree.rootNode, types)) if (inAdded(added, lineOf(fn)) && isEmpty(fn)) flag(ctx, file, fn, 'empty-function');
}

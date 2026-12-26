// quality/broad-catch.mjs: broad-catch (Ruff BLE001, Sonar S2221), for handlers.mjs, in Python, C# and C++ product code: a handler that
// catches everything, neither raises again nor, in Python, logs the traceback, and ends by going on as if nothing failed: a return, a
// continue, or a default assigned. In C++ it is a `catch (...)` that neither throws, nor
// passes the exception on, nor logs, however it ends. An empty one stays swallowed-error or empty-catch.

import { inAdded } from './findings.mjs';
import { calleeOf, descendants, field, flag, lineOf, own, statements } from './nodes.mjs';

const BROAD_PY = /\b(BaseException|Exception)\b/;
const BROAD_CS = /^(global::)?(System\.)?Exception$/;
const DEFAULTS = new Set(['none', 'true', 'false', 'integer', 'float', 'string', 'list', 'dictionary', 'tuple', 'null_literal', 'boolean_literal', 'integer_literal', 'string_literal', 'default_expression']);
const PY_EXCEPT = new Set(['except_clause', 'except_group_clause']);

// A handler goes on as if nothing failed when its last statement returns, continues, or assigns a literal default.
function goesOn(body) {
  const last = statements(body).at(-1);
  if (last?.type === 'return_statement' || last?.type === 'continue_statement') return true;
  const assigned = last?.type === 'expression_statement' ? last.namedChildren[0] : null;
  const value = assigned && (field(assigned, 'right') ?? assigned.namedChildren.at(-1));
  return Boolean(value) && /assignment/.test(assigned.type) && DEFAULTS.has(value.type);
}

// The types an except names, read as python-findings.mjs reads them: an alias is not a type.
export function pythonCaught(clause) {
  const value = field(clause, 'value') ?? clause.namedChildren.find((c) => c.type !== 'block' && c.type !== 'comment');
  return { types: value?.type === 'as_pattern' ? value.namedChildren[0]?.text ?? '' : value?.text ?? null, alias: value?.type === 'as_pattern' ? field(value, 'alias')?.text : null };
}

const LOGS_TRACEBACK = (call) => /\.exception$/.test(field(call, 'function')?.text ?? '') || /\bexc_info\s*=/.test(field(call, 'arguments')?.text ?? '');

function pythonBroad(clause) {
  const body = clause.namedChildren.find((c) => c.type === 'block');
  const { types } = pythonCaught(clause);
  if (!body || (types !== null && !BROAD_PY.test(types))) return false;
  return own(body, ['raise_statement']).length === 0 && !own(body, ['call']).some(LOGS_TRACEBACK) && goesOn(body);
}

/** The declaration of what a C# catch catches, or undefined for a bare catch. */
export const csDeclaration = (clause) => clause.namedChildren.find((c) => c.type === 'catch_declaration');

function csharpBroad(clause) {
  const declaration = csDeclaration(clause);
  const body = field(clause, 'body');
  if (declaration && !BROAD_CS.test(field(declaration, 'type')?.text.replace(/\s+/g, '') ?? '')) return false;
  if (clause.namedChildren.some((c) => c.type === 'catch_filter_clause')) return false;
  return Boolean(body) && own(body, ['throw_statement']).length === 0 && goesOn(body);
}

// What hands the exception on: std::rethrow_exception, std::throw_with_nested, or std::current_exception kept for another thread.
const PASSES_ON = /(^|::)(rethrow_exception|throw_with_nested|current_exception)$/;
// A log call by the words of what it calls, as LOG(ERROR), logger->error, spdlog::error, LogError or perror, so that catalog.clear is none.
const WORD_BREAK = /[^A-Za-z]+|(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/;
const LOG_WORD = /^((spd|sys|g|v)?log(ger|ging)?|perror)$/i;
const ERROR_STREAM = /^(w?cerr|w?clog|stderr)$/;
const reportsError = (callee) => PASSES_ON.test(callee) || callee.split(WORD_BREAK).some((w) => LOG_WORD.test(w));

function cppBroad(clause) {
  const body = field(clause, 'body');
  const everything = field(clause, 'parameters')?.children.some((c) => c.type === '...');
  if (!everything || statements(body).length === 0 || own(body, ['throw_statement']).length > 0) return false;
  return !own(body, ['call_expression']).some((c) => reportsError(calleeOf(c))) && !own(body, ['identifier']).some((i) => ERROR_STREAM.test(i.text));
}

const CATCH = new Set(['catch_clause']);
const READERS = Object.freeze({
  python: { clauses: PY_EXCEPT, broad: pythonBroad },
  'c-sharp': { clauses: CATCH, broad: csharpBroad },
  cpp: { clauses: CATCH, broad: cppBroad },
});

/** broad-catch on one Python, C# or C++ product file the change touched: { file, tree, added, language }. */
export function scoreBroadCatches(ctx, { file, tree, added, language }) {
  const { clauses, broad } = READERS[language];
  for (const clause of descendants(tree.rootNode, clauses)) {
    if (inAdded(added, lineOf(clause)) && broad(clause)) flag(ctx, file, clause, 'broad-catch');
  }
}

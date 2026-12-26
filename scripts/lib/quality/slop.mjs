// quality/slop.mjs: habits of hastily written code, looked for in what a change added. Each is cheap to see in the parse tree and each
// has an honest use now and then, so most are advice, while debugger, focused-test and unsafe-cast fail:
// - empty-catch: a catch that does nothing and does not say why. A comment inside is the why.
// - log-only-catch: a catch that only logs, so the failure carries on as if it had not happened.
// - rethrow-catch: a catch that throws the same error unchanged, which only adds nesting.
// - focused-test and skipped-test: .only, fit, .skip and xit left in a test file. A focused test silently stops the rest of the suite.
// - console and debugger: debugging output and breakpoints left in product code.
// - unused-binding: a local, or a trailing parameter, that nothing reads.
// - unsafe-cast: in TypeScript product code, a cast that switches the type checker off: as any, as never, <any>, or a double cast
//   through unknown or any. An independent review of benchmark changes blocked on these. It fails: well-kept projects hold many, but
//   their recent commits added one in 2 of 126 (1.6%), so a change rarely needs one. Test code is not checked.

import { scoreDisguises } from './disguise.mjs';
import { report, inAdded, overlaps } from './findings.mjs';
import { isProgram } from './programs.mjs';

const field = (node, name) => node.childForFieldName(name);
const lineOf = (node) => node.startPosition.row + 1;
const FUNCTIONS = new Set(['function_declaration', 'function_expression', 'function', 'arrow_function', 'method_definition', 'generator_function_declaration', 'generator_function']);
const CONSOLE = /^console\.(log|debug|trace|dir|table)$/;
const LOGGER = /^(console|logger|log|this\.logger|this\.log)\.\w+$/;
// C# names its logger by habit rather than by one convention (_logger, Logger, Log, LOG), so the name is matched without regard to case.
const CS_LOGGER = /^(this\.)?(console|_?logger|_?log)\.\w+$/i;
const FOCUSED = /^(describe|it|test|context|suite|specify)\.only$|^(fit|fdescribe|ftest)$/;
const SKIPPED = /^(describe|it|test|context|suite|specify)\.skip$|^(xit|xdescribe|xtest|xcontext)$/;

// Every node of a type under `node`.
function nodes(node, types, out = []) {
  if (types.has(node.type)) out.push(node);
  for (const c of node.namedChildren) nodes(c, types, out);
  return out;
}

// The nodes of some types that start on a line the change added.
const addedNodes = (tree, types, added) => nodes(tree.rootNode, new Set(types)).filter((n) => inAdded(added, lineOf(n)));
const flag = (ctx, file, node, rule) => report(ctx, { rule, file, line: lineOf(node), value: 1, limit: 0 });

const statements = (block) => (block ? block.namedChildren.filter((c) => c.type !== 'comment') : []);
const calleeText = (call) => field(call, 'function')?.text.replace(/\s+/g, '') ?? '';

function catchRule(clause) {
  const body = field(clause, 'body') ?? clause.namedChildren.find((c) => c.type === 'block');
  const inside = statements(body);
  if (inside.length === 0) return body?.namedChildren.length ? null : 'empty-catch';
  if (inside.length !== 1) return null;
  const [only] = inside;
  const call = only.type === 'expression_statement' ? only.namedChildren[0] : null;
  if (call?.type === 'call_expression' && LOGGER.test(calleeText(call))) return 'log-only-catch';
  if (call?.type === 'invocation_expression' && CS_LOGGER.test(calleeText(call))) return 'log-only-catch';
  const declaration = clause.namedChildren.find((c) => c.type === 'catch_declaration');
  const param = field(clause, 'parameter') ?? (declaration && field(declaration, 'name'));
  const thrown = only.type === 'throw_statement' ? only.namedChildren.filter((c) => c.type !== 'comment') : null;
  return thrown && (thrown.length === 0 || (param && thrown[0].text === param.text)) ? 'rethrow-catch' : null;
}

// A test's cleanup that logs what it could not remove and carries on is right there, so log-only-catch holds product code only. A
// rethrow-only catch before another catch of the same try keeps one error away from the broader handler, which is its purpose.
const HELD = Object.freeze({
  'log-only-catch': (clause, test) => !test,
  'rethrow-catch': (clause) => clause.nextNamedSibling?.type !== 'catch_clause',
});

// Of these rules C++ is read for empty-catch alone.
const readsRule = (language, rule) => language !== 'cpp' || rule === 'empty-catch';

function scoreCatches(ctx, { file, tree, added, language, test }) {
  for (const clause of addedNodes(tree, ['catch_clause'], added)) {
    const rule = catchRule(clause);
    if (rule && readsRule(language, rule) && (HELD[rule]?.(clause, test) ?? true)) flag(ctx, file, clause, rule);
  }
}

function scoreTests(ctx, { file, tree, added }) {
  for (const call of addedNodes(tree, ['call_expression'], added)) {
    const callee = calleeText(call);
    if (FOCUSED.test(callee)) flag(ctx, file, call, 'focused-test');
    if (SKIPPED.test(callee)) flag(ctx, file, call, 'skipped-test');
  }
}

function scoreDebugging(ctx, { file, tree, added }) {
  const program = isProgram(file, tree.rootNode.text);
  for (const node of addedNodes(tree, ['call_expression', 'debugger_statement'], added)) {
    if (node.type === 'debugger_statement') flag(ctx, file, node, 'debugger');
    else if (!program && CONSOLE.test(calleeText(node))) flag(ctx, file, node, 'console');
  }
}

const ESCAPES = new Set(['any', 'never']);
const CASTS = new Set(['as_expression', 'type_assertion']);
const unwrap = (node) => (node?.type === 'parenthesized_expression' ? unwrap(node.namedChildren[0]) : node);
const castType = (node) => node.namedChildren.find((c) => c.type !== 'comment' && (node.type === 'type_assertion' ? c.type === 'type_arguments' : c !== node.namedChildren[0]));
const castTarget = (node) => castType(node)?.text.replace(/[<>()\s]/g, '');
const castInner = (node) => unwrap(node.namedChildren.find((c) => c !== castType(node) && c.type !== 'comment'));
const enclosingCast = (node) => { let p = node.parent; while (p?.type === 'parenthesized_expression') p = p.parent; return CASTS.has(p?.type); };
// A cast the checker cannot check: to any or never, or to anything at all by way of unknown or any, with or without parentheses and in
// either syntax. Only the outermost cast of a chain is flagged, so x as unknown as T is one finding.
function unsafeCast(node) {
  if (enclosingCast(node)) return false;
  const chain = [];
  for (let n = node; CASTS.has(n?.type); n = castInner(n)) chain.push(castTarget(n));
  return chain.some((t) => ESCAPES.has(t)) || (chain.length > 1 && chain.slice(1).some((t) => t === 'unknown'));
}

function scoreCasts(ctx, { file, tree, added }) {
  for (const node of addedNodes(tree, ['as_expression', 'type_assertion'], added)) if (unsafeCast(node)) flag(ctx, file, node, 'unsafe-cast');
}

// The simple names a function takes, in order: a, b = 1, and TypeScript's a: T. A destructured parameter is null.
function paramNames(fn) {
  const params = field(fn, 'parameters')?.namedChildren.filter((c) => c.type !== 'comment') ?? (field(fn, 'parameter') ? [field(fn, 'parameter')] : []);
  return params.map((p) => {
    const name = p.type === 'identifier' ? p : field(p, 'pattern') ?? field(p, 'left');
    return name?.type === 'identifier' ? name : null;
  });
}

// How often each name is read inside a function, nested functions included, counting every identifier with its text.
function reads(fn) {
  const counts = new Map();
  for (const id of nodes(fn, new Set(['identifier', 'shorthand_property_identifier']))) counts.set(id.text, (counts.get(id.text) ?? 0) + 1);
  return counts;
}

// The locals a function declares itself, not those of a function nested in it.
function locals(fn) {
  const out = [];
  const visit = (n) => {
    if (n !== fn && FUNCTIONS.has(n.type)) return;
    if (n.type === 'variable_declarator' && field(n, 'name')?.type === 'identifier') out.push(field(n, 'name'));
    for (const c of n.namedChildren) visit(c);
  };
  visit(fn);
  return out;
}

// A method of a class that extends another keeps the parameters of the signature it overrides, read or not.
const overrides = (fn) => fn.type === 'method_definition' && Boolean(fn.parent?.parent?.namedChildren.some((c) => c.type === 'class_heritage'));

function scoreBindings(ctx, { file, fn, added }) {
  const counts = reads(fn);
  const unread = (id) => id && !id.text.startsWith('_') && (counts.get(id.text) ?? 0) <= 1 && inAdded(added, lineOf(id));
  const params = paramNames(fn);
  // A parameter before one that is read holds its place, so only those after the last read one are unused.
  const lastRead = params.findLastIndex((p) => p === null || !unread(p));
  const unused = counts.has('arguments') || !field(fn, 'body') || overrides(fn) ? [] : params.slice(lastRead + 1);
  for (const id of [...unused, ...locals(fn).filter(unread)]) report(ctx, { rule: 'unused-binding', file, line: lineOf(id), name: id.text, value: 0, limit: 1 });
}

function scoreFunctions(ctx, { file, tree, added }) {
  for (const fn of nodes(tree.rootNode, FUNCTIONS)) if (overlaps(added, lineOf(fn), fn.endPosition.row + 1)) scoreBindings(ctx, { file, fn, added });
}

/** Every habit above, and the disguises in disguise.mjs, in what a change added to one file. C# and C++ are checked for their catches only. */
export function scoreSlop(ctx, { file, tree, added, language, test }) {
  scoreCatches(ctx, { file, tree, added, language, test });
  if (language === 'c-sharp' || language === 'cpp') return;
  if (test) return scoreTests(ctx, { file, tree, added });
  scoreDebugging(ctx, { file, tree, added });
  scoreFunctions(ctx, { file, tree, added });
  scoreDisguises(ctx, { file, tree, added });
  if (language === 'typescript' || language === 'tsx') scoreCasts(ctx, { file, tree, added });
}

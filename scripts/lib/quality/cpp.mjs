// quality/cpp.mjs: what is C++'s own in reading a function. The grammar holds no name on a function: it sits inside a declarator, under
// the pointers and references of the return type, beside the parameters. A method written in its class is named with the class, as one
// written outside it already is, so both read Cache::Insert.

const field = (node, name) => node.childForFieldName(name);
const CLASSES = new Set(['class_specifier', 'struct_specifier', 'union_specifier']);
const DECLARATORS = new Set(['function_declarator', 'abstract_function_declarator', 'lambda_declarator', 'pointer_declarator', 'reference_declarator', 'parenthesized_declarator', 'attributed_declarator']);
const WITH_PARAMETERS = new Set(['function_declarator', 'abstract_function_declarator', 'lambda_declarator']);
const NO_BODY = new Set(['default_method_clause', 'delete_method_clause']);
const QUALIFIERS = new Set(['type_qualifier', 'ref_qualifier']);

// A reference's or a parenthesis's inner declarator has no field of its own.
const inner = (declarator) => field(declarator, 'declarator') ?? declarator.namedChildren.find((c) => DECLARATORS.has(c.type) || /identifier$/.test(c.type)) ?? null;

// The name a declarator declares, and the part that holds its parameters. A function that returns a pointer to a function has two
// parameter lists, and its own is the one nearest its name.
function partsOf(fn) {
  let holder = null;
  let node = field(fn, 'declarator');
  while (node && DECLARATORS.has(node.type)) {
    if (WITH_PARAMETERS.has(node.type)) holder = node;
    node = inner(node);
  }
  return { name: node, holder: holder ?? conversionOf(node) };
}

// `operator bool() const` is one node, under the qualifier when it is written outside its class, and holds its own parameters.
function conversionOf(name) {
  let node = name;
  while (node?.type === 'qualified_identifier') node = field(node, 'name');
  return node?.type === 'operator_cast' ? field(node, 'declarator') : null;
}

const COMMENT = /\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
const spaced = (text) => text.replace(COMMENT, ' ').replace(/\s+/g, ' ').replace(/ ?:: ?/g, '::').replace(/\boperator (?=\W)/, 'operator').trim();

// A conversion operator's node runs on over its parameters, which are not part of its name.
const nameText = (name) => {
  const conversion = conversionOf(name);
  return spaced(conversion ? name.text.slice(0, conversion.startIndex - name.startIndex) : name.text);
};

// The classes around a function, outermost first. A friend written in a class is not a member of it.
function classesAround(fn) {
  const names = [];
  for (let p = fn.parent; p && p.type !== 'function_definition' && p.type !== 'friend_declaration'; p = p.parent) {
    if (CLASSES.has(p.type) && field(p, 'name')) names.unshift(spaced(field(p, 'name').text));
  }
  return names;
}

/** Whether a declaration or definition is of a function: its name is what takes the parameters, where a pointer to a function's is not. */
export function declaresFunction(node) {
  const { name } = partsOf(node);
  return name !== null && (conversionOf(name) !== null || WITH_PARAMETERS.has(name.parent?.type));
}

/** Whether a function is `= default` or `= delete`. */
export const isDefaulted = (node) => node.namedChildren.some((c) => NO_BODY.has(c.type));

const isDefinition = (node) => node.type === 'function_definition' && field(node, 'declarator') !== null;

/** A C++ function's name with its qualifier, or null for a node that is not a C++ function definition. */
export function cppName(node) {
  const name = isDefinition(node) ? partsOf(node).name : null;
  return name ? [...classesAround(node), nameText(name)].join('::') : null;
}

/** Whether a node is written as a C++ function definition and has no body to measure: `= default`, `= delete`, or no parameters at all,
 * which is how the grammar reads a class with a macro it does not know in front of its name. */
export const isBodiless = (node) => isDefinition(node) && (partsOf(node).holder === null || isDefaulted(node));

/** A C++ function's or lambda's parameter list, or null. */
export function cppParameters(node) {
  const { holder } = partsOf(node);
  return holder && field(holder, 'parameters');
}

/** What tells one overload from another beside the parameters: the const and & written after them. */
export function cppQualifiers(node) {
  const { holder } = partsOf(node);
  return holder ? holder.namedChildren.filter((c) => QUALIFIERS.has(c.type)).map((c) => ` ${c.text}`).join('') : '';
}

/** `f(void)` is how C writes a function that takes nothing. */
export const isVoid = (parameter) => parameter.type === 'parameter_declaration' && parameter.text === 'void';

const WHOLE = new Set(['function_definition', 'template_declaration', 'class_specifier', 'struct_specifier', 'namespace_definition', 'declaration']);

/** The parts of a C++ error that are lost. One brace the parser cannot place can put a whole file under one error, and the functions and
 * classes it read whole there are still followed. */
export const lostParts = (error) => {
  const lost = error.children.filter((c) => c.hasError || !WHOLE.has(c.type));
  return lost.length === error.childCount ? [error] : lost;
};

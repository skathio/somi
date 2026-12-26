// quality/conditions.mjs: condition-complexity's measure (Sonar S1067), the most boolean and conditional operators in one expression of
// a unit. Cognitive complexity counts a run of like operators once, so `a && b && c && d` costs 1 there and 3 here. An operator under
// another joins its count, through parentheses and negation. A new count starts in call arguments, an object, dictionary or C++
// brace literal and JSX, as SonarJS does, and a nested function is a unit of its own.

const CONDITIONS = new Set(['ternary_expression', 'conditional_expression', 'boolean_operator']);
const BOOLEAN = new Set(['&&', '||']);
const FRESH_COUNT = new Set(['arguments', 'argument_list', 'object', 'dictionary', 'jsx_element', 'jsx_self_closing_element', 'jsx_fragment',
  'anonymous_object_creation_expression', 'initializer_expression', 'initializer_list']);

/** The count for one unit, given where a unit ends, isFunction, and a binary expression's operator. */
export function conditionCount(unit, { isFunction, operator }) {
  let max = 0;
  const walk = (node, count) => {
    if (node !== unit && isFunction(node)) return;
    let here = FRESH_COUNT.has(node.type) ? null : count;
    if (CONDITIONS.has(node.type) || (node.type === 'binary_expression' && BOOLEAN.has(operator(node)))) {
      here ??= { n: 0 };
      here.n += 1;
      max = Math.max(max, here.n);
    }
    for (const c of node.namedChildren) walk(c, here);
  };
  walk(unit, null);
  return max;
}

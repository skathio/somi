// quality/cpp-members.mjs: the methods of a C++ class, for class-methods in design.mjs. A class body declares most of its methods without
// a body, beside fields the grammar gives the same node type, so a method is told by its declarator.

import { declaresFunction, isDefaulted } from './cpp.mjs';
import { field } from './nodes.mjs';

const CLASSES = new Set(['class_specifier', 'struct_specifier']);
const DECLARED = new Set(['field_declaration', 'declaration', 'function_definition']);
// What wraps members without being one: a template's head, and a conditional of the preprocessor.
const WRAPPERS = new Set(['template_declaration', 'preproc_if', 'preproc_ifdef', 'preproc_else', 'preproc_elif']);

/** Whether a node is a C++ class or struct with a body, not one that is only declared or named. */
export const isCppClass = (node) => CLASSES.has(node.type) && field(node, 'body') !== null;

const membersOf = (body) => body.namedChildren.flatMap((c) => (WRAPPERS.has(c.type) ? membersOf(c) : [c]));

/** How many methods a C++ class declares or defines. A friend is not a member, and one that is = default or = delete is not written. */
export const cppMethodCount = (node) => membersOf(field(node, 'body')).filter((m) => DECLARED.has(m.type) && declaresFunction(m) && !isDefaulted(m)).length;

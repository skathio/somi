// quality/cpp-macros.mjs: the macros the C++ grammar cannot follow, blanked before a file is parsed. parse.mjs calls it.

// A macro between `class` and the name, such as LEVELDB_EXPORT, is unknown to the grammar, which then reads the class as a function and
// its methods as nested in it. The name after it has to open a body or a list of bases, so `struct RECT r;` stays as it is.
const CLASS_MACRO = /\b(class|struct|union)(\s+)((?:[A-Z][A-Z0-9_]*(?:\([^()]{0,200}\))?\s+)+)(?=(?!final\b)[A-Za-z_][\w:]*\s*(?:<[^;{}()]{0,200}>\s*)?(?:final\s*)?[:{])/g;

// A macro that opens a line in front of a function's type and name, such as SPDLOG_INLINE, leaves an error on the function's first line.
// A type written in capitals is blanked as well, which changes no measure: a function's return type is not one.
// The blanks after it are taken whole, so a long run of them is not tried again from each of its characters. With no type between, it takes
// two blanks to tell a macro from the function's own name.
const FUNCTION_MACRO = /^([ \t]*)([A-Z][A-Z0-9_]+(?:[ \t]+(?![ \t])(?=[^\n;=(){}"]{0,200}[ \t*&][^\s;=(){}"]{1,200}\()|[ \t]{2,}(?![ \t])(?=[^\s;=(){}"]{1,200}\()))/gm;
// One alone on a line that is not indented, such as SPDLOG_NAMESPACE_BEGIN.
const LINE_MACRO = /^[A-Z][A-Z0-9]*_[A-Z0-9_]+[ \t]*\r?$/gm;

// These patterns read comments too, and a NOLINT or NOSONAR marker in one has to reach suppressions, so text that holds one is left as it is.
const blank = (text) => (/\bNOLINT|NOSONAR/.test(text) ? text : text.replace(/[^\r\n]/g, ' '));

/** A C++ file's text with the macros blanked that stand alone, or in front of a class's name or a function's type. Every line and column stays where it was. */
export const withoutMacros = (text) => text
  .replace(LINE_MACRO, blank)
  .replace(CLASS_MACRO, (_, keyword, space, macros) => `${keyword}${space}${blank(macros)}`)
  .replace(FUNCTION_MACRO, (_, indent, macro) => `${indent}${blank(macro)}`);

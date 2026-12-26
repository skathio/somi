// quality/parse.mjs: the vendored tree-sitter runtime and grammars, checked against their manifest before use, and a parse with limits.
// The bytes that are hashed are the bytes that run: the runtime and each grammar are handed the verified buffer, not a path. A file
// that is too large, or that the parser cannot finish in time, comes back unanalyzed, and the gate counts that as a failure.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { withoutMacros } from './cpp-macros.mjs';
import { lostParts } from './cpp.mjs';
import { firstBranches } from './csharp-preprocess.mjs';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'vendor', 'tree-sitter');
export const MAX_FILE_BYTES = 512 * 1024;
export const PARSE_TIMEOUT_MS = 5000;
const LANGUAGES = { '.js': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript', '.jsx': 'javascript', '.ts': 'typescript', '.mts': 'typescript', '.cts': 'typescript', '.tsx': 'tsx', '.css': 'css', '.cs': 'c-sharp', '.py': 'python',
  '.cpp': 'cpp', '.cc': 'cpp', '.cxx': 'cpp', '.hpp': 'cpp', '.hh': 'cpp', '.hxx': 'cpp', '.h': 'cpp' };

/** The grammar a file is parsed with, or null when the gate does not cover its language yet. */
export const languageOf = (file) => LANGUAGES[path.extname(file).toLowerCase()] ?? null;

let manifest = null;
let runtime = null;
const grammars = new Map();

/** The bytes of a vendored file, after checking them against the manifest in the same folder. */
export function verifiedFile(name, dir = DIR) {
  const list = dir === DIR ? (manifest ??= JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8'))) : JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  const entry = list.files?.[name];
  if (!entry) throw new Error(`${name} is not in the vendored manifest`);
  const bytes = fs.readFileSync(path.join(dir, name));
  if (crypto.createHash('sha256').update(bytes).digest('hex') !== entry.sha256) throw new Error(`${name} does not match its manifest, so it is not loaded`);
  return bytes;
}

// The runtime and each grammar are loaded once, as promises, so two parses that start together share one load. Each used to start its
// own, and the second start of the runtime broke the grammar the first had loaded: "Incompatible language version 0".
async function startRuntime() {
  verifiedFile('web-tree-sitter.js');
  const wasmBinary = verifiedFile('web-tree-sitter.wasm');
  const mod = await import(pathToFileURL(path.join(DIR, 'web-tree-sitter.js')).href);
  await mod.Parser.init({ wasmBinary });
  return mod;
}

async function grammar(language) {
  runtime ??= startRuntime();
  const mod = await runtime;
  if (!grammars.has(language)) grammars.set(language, mod.Language.load(verifiedFile(`tree-sitter-${language}.wasm`)));
  return { mod, grammar: await grammars.get(language) };
}

async function load(language) {
  const { mod, grammar: loaded } = await grammar(language);
  const parser = new mod.Parser();
  parser.setLanguage(loaded);
  return parser;
}

// A query is compiled once per grammar and kept: the table of them is fixed, so what they hold in the parser's memory stays bounded.
const queries = new Map();
/** A tree-sitter query on one grammar. A pattern that names a node or field the grammar does not have throws here. */
export function compiledQuery(language, source) {
  const key = `${language}\0${source}`;
  if (!queries.has(key)) queries.set(key, grammar(language).then(({ mod, grammar: loaded }) => new mod.Query(loaded, source)));
  return queries.get(key);
}

// Where the parser could not follow the code, as [first, last] lines. A grammar can lag a language's newest syntax, so an error far
// from a change does not stop the rest of the file being scored.
function errorRanges(tree, lost = (error) => [error]) {
  const out = [];
  const visit = (n) => {
    if (n.isError || n.isMissing) { out.push(...lost(n).map((p) => [p.startPosition.row + 1, p.endPosition.row + 1])); return; }
    for (const c of n.children) if (c.hasError || c.isMissing) visit(c);
  };
  visit(tree.rootNode);
  return out;
}

// A C# file the parser could not follow as written, parsed as the build that keeps the first branch of each #if (csharp-preprocess.mjs).
// It is used only when that build has fewer lines the parser could not follow, counting the branches it left out as such lines.
const linesIn = (ranges) => ranges.reduce((n, [a, b]) => n + b - a + 1, 0);

function firstBuild(parser, text, deadline, asWritten) {
  if (!/^[ \t]*#[ \t]*if\b/m.test(text)) return null;
  const { text: first, dropped } = firstBranches(text);
  const tree = parser.parse(first, null, { progressCallback: () => Date.now() > deadline });
  if (!tree) return null;
  const errors = [...errorRanges(tree), ...dropped];
  if (linesIn(errors) >= linesIn(asWritten)) { tree.delete(); return null; }
  return { tree, language: 'c-sharp', errors };
}

/**
 * { tree, language, errors } for a supported file, { unanalyzed: reason } when it could not be parsed at all, or null for a language not
 * covered. errors lists the lines the parser could not follow, which the gate does not score.
 */
export async function parseSource(file, text) {
  const language = languageOf(file);
  if (!language) return null;
  if (Buffer.byteLength(text) > MAX_FILE_BYTES) return { unanalyzed: `larger than ${MAX_FILE_BYTES} bytes` };
  const parser = await load(language);
  const deadline = Date.now() + PARSE_TIMEOUT_MS;
  try {
    const tree = parser.parse(language === 'cpp' ? withoutMacros(text) : text, null, { progressCallback: () => Date.now() > deadline });
    if (!tree) return { unanalyzed: `not parsed within ${PARSE_TIMEOUT_MS} ms` };
    if (!tree.rootNode.hasError) return { tree, language, errors: [] };
    const errors = language === 'cpp' ? errorRanges(tree, lostParts) : errorRanges(tree);
    const first = language === 'c-sharp' ? firstBuild(parser, text, deadline, errors) : null;
    if (!first) return { tree, language, errors };
    tree.delete();
    return first;
  } finally { parser.delete(); }
}

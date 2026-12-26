// quality/lint.mjs: the gate's linters over the files it scores: ESLint for JavaScript and TypeScript, Ruff for Python, clang-tidy
// for C++ and Roslynator for C#. Each runs with SoMi's own rules, and over them the
// repository's own config only where the user trusts it (lint-project.mjs). A finding is reported as lint:<linter>/<rule> where the change added
// its first line, or anywhere in the repo report; an error fails and a warning is advice. A linter that breaks fails the gate once,
// because code that was not linted must not pass as clean. One that needs a tool this machine does not have is one warning that says how to
// get it, and the gate goes on.
//
// The files linted are all those the gate scores, and with them a file its own parser could not follow, since a linter has a parser of
// its own. Only a file over the gate's size limit is left out, which the gate reports as unanalyzed already.

import { inAdded, report } from './findings.mjs';
import { CLANG_TIDY } from './lint-clang-tidy.mjs';
import { ROSLYNATOR } from './lint-csharp.mjs';
import { ESLINT } from './lint-eslint.mjs';
import { firstLine } from './lint-files.mjs';
import { trustedRoot } from './lint-project.mjs';
import { RUFF } from './lint-ruff.mjs';
import { MAX_FILE_BYTES, languageOf } from './parse.mjs';

/** The gate's linters. `unavailable` is there on one that needs what does not ship, and says why it cannot run here and how to fix it. */
export const LINTERS = Object.freeze([ESLINT, RUFF, CLANG_TIDY, ROSLYNATOR]);
const MAX_MESSAGE = 300;

// A finding about a linter itself, which has no place in the code.
const aboutLinter = (rule, message) => ({ rule, file: '.', line: 1, value: 1, limit: 0, message });
const failed = (title, e) => aboutLinter('lint-failed', `${title} did not finish: ${firstLine(e).slice(0, MAX_MESSAGE)}`);

// Whether a linter can run here. One that cannot is reported once, whatever the number of files.
function canRun(ctx, linter) {
  const missing = linter.unavailable?.();
  if (missing) ctx.warnings.push({ ...aboutLinter('lint-unavailable', missing), linter: linter.name });
  return !missing;
}

// Code a linter could not follow is unanalyzed, as code the gate's parser could not follow is, and a file is named once. Where the change did
// not add it, it is only listed.
function recordUnreadable(ctx, added, { file, line, reason }) {
  if (ctx.unanalyzed.some((u) => u.file === file)) return;
  ctx.unanalyzed.push({ file, reason });
  if (line === null || inAdded(added, line)) report(ctx, { rule: 'unanalyzed', file, line: line ?? 1, value: 1, limit: 0, reason });
}

function record(ctx, linter, { files, result }) {
  const added = new Map(files.map((f) => [f.file, f.added]));
  for (const f of result.findings.filter((x) => inAdded(added.get(x.file), x.line))) {
    const list = f.severity === 'error' ? ctx.violations : ctx.warnings;
    list.push({ rule: `lint:${linter.name}/${f.rule}`, file: f.file, line: f.line, value: 1, limit: 0, message: f.message });
  }
  for (const u of result.unreadable) recordUnreadable(ctx, added.get(u.file), u);
}

/** Lints `files`, each { file, text, added } with the lines to report on, and adds what is found to ctx. Nothing runs when linting is off. */
export async function scoreLint(ctx, files) {
  if (!ctx.lint?.enabled) return;
  const readable = files.filter((f) => Buffer.byteLength(f.text) <= MAX_FILE_BYTES);
  const runs = LINTERS.map((linter) => ({ linter, files: readable.filter((f) => linter.languages.has(languageOf(f.file))) })).filter((r) => r.files.length > 0 && canRun(ctx, r.linter));
  const root = trustedRoot(ctx.root, ctx.lint.project_config);
  const results = await Promise.allSettled(runs.map((r) => r.linter.run(r.files.map(({ file, text }) => ({ file, text })), root)));
  for (const [i, { status, value, reason }] of results.entries()) {
    const { linter, files: linted } = runs[i];
    if (status === 'fulfilled') record(ctx, linter, { files: linted, result: value });
    else ctx.violations.push(failed(linter.title, reason));
  }
}

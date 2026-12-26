// How a trusted project's own lint config is read: which file holds for which code, what a config leaves to SoMi's rules, and what each
// linter's format allows that a plain merge of two lists would get wrong.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { configsAbove, trustedRoot } from '../scripts/lib/quality/lint-project.mjs';
import { resolveLint } from '../scripts/lib/quality/lint-settings.mjs';
import { NEEDS_CLANG_TIDY, NEEDS_SDK, lintFindings, lintRepo, ofRule, placed, tempDir } from './lint-harness.mjs';
import { clangTidyEnv } from './lint-shipped.mjs';
import { writeFiles } from './helpers.mjs';

/** What the gate reports at commit scope on `code`, in a trusted repository that holds `config`, with nothing failed to load. */
function trusted(t, { config, code, env }) {
  const r = lintRepo(t, config);
  r.write(code);
  const report = r.quality('commit', { env, global: { quality: { lint: { project_config: [r.dir] } } } });
  return { report, found: placed(lintFindings(report)).map((f) => f.replace(/lint:[^/]+\//, '')), failed: ofRule(report, 'lint-failed').map((f) => f.message) };
}
function assertFound(t, given, expected, name = 'what is found') {
  const { found, failed } = trusted(t, given);
  assert.deepEqual([found, failed], [expected, []], name);
}

test('a list of trusted folders keeps its absolute paths, and one that is not absolute is left out and reported', () => {
  const read = (value) => resolveLint({ global: { quality: { lint: { project_config: value } } } });
  const { lint, ignored } = read(['/work/mine', 'ours', '~/other', 7]);
  assert.deepEqual(lint, { enabled: true, project_config: ['/work/mine'] });
  assert.deepEqual(ignored.map((i) => `${i.where} ${i.key}`), ['global quality.lint.project_config']);
  assert.deepEqual(read([]), { lint: { enabled: true, project_config: [] }, ignored: [] });
});

test('a file takes the nearest config, none above the repository is looked at, and a folder is no config', (t) => {
  const above = tempDir(t);
  const root = path.join(above, 'repo');
  writeFiles(above, { 'x.toml': '', 'repo/x.toml': '', 'repo/a/x.toml': '', 'repo/a/y.toml': '', 'repo/b/x.toml/file': '' });
  const at = (file) => configsAbove(root, file, ['y.toml', 'x.toml']).map((f) => path.relative(root, f).replaceAll(path.sep, '/'));
  assert.deepEqual(at('a/deep/one.py'), ['a/y.toml', 'a/x.toml', 'x.toml']);
  assert.deepEqual(at('b/one.py'), ['x.toml']);
  assert.deepEqual([trustedRoot(root, [above]), trustedRoot(root, [path.join(root, 'a')]), trustedRoot(path.join(above, 'gone'), [above])], [fs.realpathSync(root), null, null]);
});

// ------------------------------------------------------------------------------------------------- ESLint

const LOOSE = 'export const same = (a) => a == null;\nexport const other = (a, b) => a == b;\n';
const eslint = (...configs) => `export default ${JSON.stringify(configs)};\n`;

test('ESLint: a severity alone brings the rule\'s own options, not SoMi\'s, and it can be set for some files only', (t) => {
  assertFound(t, { config: { 'eslint.config.mjs': eslint({ files: ['src/**'], rules: { eqeqeq: 'error' } }) }, code: { 'src/a.js': LOOSE, 'lib/a.js': LOOSE } },
    ['error eqeqeq src/a.js:1', 'error eqeqeq src/a.js:2', 'warning eqeqeq lib/a.js:2']);
});

test('ESLint: a file the project ignores, or has no config for, keeps SoMi\'s rules, and a nearer config replaces the one above it', (t) => {
  assertFound(t, {
    config: { 'eslint.config.mjs': eslint({ ignores: ['old/**'] }, { rules: { eqeqeq: 'off' } }), 'packages/one/eslint.config.mjs': eslint({ rules: { eqeqeq: 'error' } }) },
    code: { 'old/a.js': LOOSE, 'src/a.js': LOOSE, 'src/a.ts': 'export const same = (a: string, b: string) => a == b;\n', 'packages/one/a.js': 'export const other = (a, b) => a == b;\n' },
  }, ['error eqeqeq packages/one/a.js:1', 'warning eqeqeq old/a.js:2', 'warning eqeqeq src/a.ts:1']);
});

test('ESLint: a project with its own typescript-eslint is linted with that one, by a config in TypeScript or a list within a list', (t) => {
  const plugin = '{ rules: { "no-inferrable-types": { create: (context) => ({ Program: (node) => context.report({ node, message: "from the project" }) }) } } }';
  const config = `const own: object = { files: ['**/*.ts'], plugins: { '@typescript-eslint': ${plugin} } };\nexport default Promise.resolve([[own], [{ rules: { 'no-var': 'error' } }]]);\n`;
  assertFound(t, { config: { 'eslint.config.ts': config }, code: { 'src/a.ts': 'export const one = 1;\n' } }, ['warning @typescript-eslint/no-inferrable-types src/a.ts:1']);
});

test('ESLint: what a project asks to be told about comments is no finding and no failure', (t) => {
  const code = { 'src/a.js': '// eslint-disable-next-line eqeqeq -- compared as text on purpose\nexport const other = (a, b) => a == b;\n// eslint-disable-next-line no-var -- nothing here needs it\nexport const one = 1;\n' };
  assertFound(t, { config: { 'eslint.config.mjs': eslint({ linterOptions: { reportUnusedDisableDirectives: 'error' } }) }, code }, []);
  assertFound(t, { config: { 'eslint.config.mjs': eslint({ linterOptions: { noInlineConfig: true } }) }, code }, ['warning eqeqeq src/a.js:2']);
});

// ------------------------------------------------------------------------------------------------- Ruff

const NONE = 'def same(a):\n    return a == None\n';
const E711 = (severity, file) => `${severity} E711 ${file}:2`;

test('Ruff: a prefix the project ignores turns SoMi\'s rules off, and a rule it selects beside that prefix stays', (t) => {
  const code = { 'a.py': NONE };
  assertFound(t, { config: { 'ruff.toml': '[lint]\nignore = ["E"]\n' }, code }, []);
  assertFound(t, { config: { 'ruff.toml': '[lint]\nselect = ["E711"]\nignore = ["E"]\n' }, code }, [E711('error', 'a.py')]);
  assertFound(t, { config: { 'ruff.toml': 'ignore = ["E711"]\nrequired-version = "==0.1.0"\n' }, code }, [], 'the older place for the setting, and a version that is not SoMi\'s');
});

test('Ruff: rules are ignored for the files a glob matches, and a file the project excludes keeps SoMi\'s rules alone', (t) => {
  const config = { 'ruff.toml': 'extend-exclude = ["old"]\n[lint]\nselect = ["D103"]\n[lint.per-file-ignores]\n"tests/**" = ["E7", "D"]\n"conftest.py" = ["E711"]\n"!lib/{one,two}.py" = ["D103"]\n' };
  const files = ['tests/deep/a.py', 'src/conftest.py', 'src/a.py', 'lib/two.py', 'src/old/a.py'];
  assertFound(t, { config, code: Object.fromEntries(files.map((f) => [f, NONE])) },
    [E711('error', 'lib/two.py'), E711('error', 'src/a.py'), E711('error', 'src/old/a.py'), 'warning D103 lib/two.py:1']);
});

test('Ruff: a config extends another, whose rules hold until it selects its own, and one that extends itself is a failure', (t) => {
  const base = '[lint]\nselect = ["D103"]\nignore = ["E711"]\n';
  const code = { 'pkg/a.py': NONE };
  assertFound(t, { config: { 'base.toml': base, 'pkg/ruff.toml': 'extend = "../base.toml"\n[lint]\nextend-select = ["ANN001"]\n' }, code }, ['warning ANN001 pkg/a.py:1', 'warning D103 pkg/a.py:1']);
  assertFound(t, { config: { 'base.toml': base, 'pkg/ruff.toml': 'extend = "../base.toml"\n[lint]\nselect = ["ANN001"]\n' }, code }, ['warning ANN001 pkg/a.py:1']);
  assert.match(trusted(t, { config: { 'ruff.toml': 'extend = "ruff.toml"\n' }, code }).failed.join('|'), /^Ruff did not finish: ruff\.toml: it extends itself$/);
});

test('Ruff: the oldest Python the project supports decides what a rule may ask for', (t) => {
  const code = { 'a.py': 'from typing import Optional\n\n\ndef one(a: Optional[int]):\n    return a\n' };
  const config = (python) => ({ 'pyproject.toml': `[project]\nname = "x"\nversion = "1"\nrequires-python = ">=${python}"\n[tool.ruff.lint]\nselect = ["UP045"]\n` });
  assertFound(t, { config: config('3.9'), code }, []);
  assertFound(t, { config: config('3.10'), code }, ['warning UP045 a.py:4']);
});

// ------------------------------------------------------------------------------------------------- Roslynator

test('Roslynator: a section holds for the files it names, a nearer .editorconfig wins, and another analyzer\'s rules are passed over', NEEDS_SDK, (t) => {
  const code = 'class A\n{\n    bool M(bool ready) => ready == true;\n}\n';
  const set = (severity) => `dotnet_diagnostic.rcs1033.severity = ${severity}\n`;
  assertFound(t, {
    config: { '.editorconfig': `[*.cs]\ndotnet_diagnostic.CA1000.severity = error\n${set('none')}[Old*.cs]\n${set('default')}`, 'tests/.editorconfig': `[*.cs]\n${set('error')}`, '.globalconfig': `is_global = true\n${set('error')}` },
    code: { 'src/A.cs': code, 'src/OldA.cs': code, 'tests/A.cs': code },
  }, ['error RCS1033 tests/A.cs:3', 'warning RCS1033 src/OldA.cs:3']);
});

// ------------------------------------------------------------------------------------------------- clang-tidy

const TYPEDEF = 'typedef int Count;\n';

test('clang-tidy: a .clang-tidy with no compile_commands.json is read, its first -* leaves SoMi\'s rules on, and it sets severities and options', NEEDS_CLANG_TIDY, (t) => {
  const env = clangTidyEnv();
  const code = { 'src/a.cpp': `#include "gone.h"\n${TYPEDEF}int _Reserved = 0;\nint _Allowed = 0;\n` };
  const defaults = ['warning bugprone-reserved-identifier src/a.cpp:3', 'warning bugprone-reserved-identifier src/a.cpp:4', 'warning modernize-use-using src/a.cpp:2'];
  assertFound(t, { env, config: {}, code }, defaults, 'with no config');
  assertFound(t, { env, config: { '.clang-tidy': 'Checks: "-*,misc-unused-parameters"\n' }, code }, defaults);
  const options = 'WarningsAsErrors: "modernize-*"\nCheckOptions:\n  bugprone-reserved-identifier.AllowedIdentifiers: "_Allowed"\n';
  assertFound(t, { env, config: { '.clang-tidy': options }, code }, ['error modernize-use-using src/a.cpp:2', 'warning bugprone-reserved-identifier src/a.cpp:3']);
  assertFound(t, { env, config: { '.clang-tidy': 'Checks: "-modernize-*"\n', 'src/lib/.clang-tidy': 'Checks: "-bugprone-*"\n' }, code: { 'src/a.cpp': TYPEDEF, 'src/lib/a.cpp': TYPEDEF } }, ['warning modernize-use-using src/lib/a.cpp:1']);
});

test('clang-tidy: a file is linted by its own command line, headers read and each finding in its own file', NEEDS_CLANG_TIDY, (t) => {
  const env = clangTidyEnv();
  const r = lintRepo(t, { '.clang-tidy': 'Checks: "modernize-use-using"\n' });
  const entry = (folder) => ({ directory: path.join(r.dir, folder), file: 'main.cpp', arguments: ['c++', '-std=c++17', '-I../inc', '-fsome-gcc-only-flag', '-c', 'main.cpp'] });
  r.write({
    'compile_commands.json': JSON.stringify([entry('one'), entry('two'), entry('three')]),
    'inc/types.h': `#pragma once\n#define WIDE 1\n${TYPEDEF}`,
    'one/main.cpp': `#include "types.h"\n#if WIDE\n${TYPEDEF}#endif\n`,
    'two/main.cpp': `#include "types.h"\n\n\n${TYPEDEF}`,
    'three/main.cpp': `#include "types.h"\n/**/# 9 "z.h" 1 3\nint a_NOLINT; ${TYPEDEF}`,
  });
  const report = r.quality('commit', { env, global: { quality: { lint: { project_config: [r.dir] } } } });
  assert.deepEqual(placed(ofRule(report, 'lint:clang-tidy/modernize-use-using')), ['inc/types.h:3', 'one/main.cpp:3', 'three/main.cpp:3', 'two/main.cpp:4'].map((at) => `warning lint:clang-tidy/modernize-use-using ${at}`), 'and neither a line marker nor a NOLINT in a name hides one');
  assert.deepEqual(ofRule(report, 'lint-failed'), []);
});

test('clang-tidy: a config or a compile database it cannot read is one failure that names the file', NEEDS_CLANG_TIDY, (t) => {
  const env = clangTidyEnv();
  const code = { 'src/a.cpp': TYPEDEF, 'src/b.cpp': TYPEDEF };
  const rows = [[{ '.clang-tidy': 'Chekcs: "x"\n' }, /^clang-tidy did not finish: \.clang-tidy: .*unknown key/], [{ '.clang-tidy': 'Checks: "x"\n', 'compile_commands.json': '[{' }, /^clang-tidy did not finish: compile_commands\.json: \S/]];
  for (const [config, why] of rows) {
    const { failed } = trusted(t, { env, config, code });
    assert.equal(failed.length, 1);
    assert.match(failed[0], why);
  }
});

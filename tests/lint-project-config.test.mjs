// A project's own lint config, merged on top of SoMi's default for a repository the user's global config trusts: which folders are
// trusted, that nothing is loaded from any other, what each linter's config changes and what it leaves alone, that a benchmark reads none,
// and what a config that breaks does to the gate. Each linter's default findings on a plant are read first, and the project's config is
// written against them, so no test here depends on which rules SoMi's defaults hold.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { runQuality } from '../scripts/lib/quality/run.mjs';
import { CPP_PLANT, CS_PLANT, JS_PLANT, NEEDS_CLANG_TIDY, NEEDS_SDK, PY_PLANT, homeEnv, lintFindings, lintRepo, ofRule, placed, ruleName, runCli, tempDir } from './lint-harness.mjs';
import { clangTidyEnv } from './lint-shipped.mjs';

const trusting = (...folders) => ({ quality: { lint: { project_config: folders } } });
const unique = (findings) => [...new Set(findings.map(ruleName))];
/** The rules a plant's default findings hold, one that fails, one that advises, and what is left without them. */
function defaultsOf(findings) {
  const [errors, warnings] = ['error', 'warning'].map((s) => unique(findings.filter((f) => f.severity === s)));
  assert.ok(errors.length > 0 && warnings.length > 0, `the defaults report an error and a warning: ${placed(findings).join(', ')}`);
  const [failing] = errors;
  const [advising] = warnings.filter((w) => w !== failing);
  return { failing, advising, rest: placed(findings.filter((f) => ![failing, advising].includes(ruleName(f)))) };
}
const severitiesOf = (findings, rule) => [...new Set(findings.filter((f) => ruleName(f) === rule).map((f) => f.severity))];
const without = (findings, ...rules) => placed(findings.filter((f) => !rules.includes(ruleName(f))));

// ------------------------------------------------------------------------------------------------- which folders are trusted

const ADDED = 'no-restricted-syntax';
const ESLINT = ({ marker, rules = {}, module = true }) => {
  const body = `[{ rules: ${JSON.stringify({ [ADDED]: ['error', 'FunctionDeclaration'], ...rules })} }]`;
  return module
    ? `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(marker)}, 'loaded');\nexport default ${body};\n`
    : `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'loaded');\nmodule.exports = ${body};\n`;
};
function eslintRepo(t, options = {}) {
  const marker = path.join(tempDir(t), 'config-was-loaded');
  const r = lintRepo(t, { 'eslint.config.mjs': ESLINT({ marker, ...options }) });
  r.write({ 'src/plant.js': JS_PLANT.text });
  const loaded = () => { const was = fs.existsSync(marker); fs.rmSync(marker, { force: true }); return was; };
  return { ...r, loaded };
}

test('an ESLint config is loaded only for a repository at or under a trusted folder, after resolving links', (t) => {
  const r = eslintRepo(t);
  const links = tempDir(t);
  const [link, elsewhere] = [path.join(links, 'to-repo'), path.join(links, 'other')];
  fs.symlinkSync(r.dir, link);
  fs.mkdirSync(elsewhere);
  const rows = [
    ['no list', {}, false],
    ['an empty list', trusting(), false],
    ['the repository itself', trusting(r.dir), true],
    ['with a slash at the end', trusting(`${r.dir}/`), true],
    ['a folder above it', trusting(path.dirname(r.dir)), true],
    ['the second in the list', trusting(elsewhere, r.dir), true],
    ['a link to it', trusting(link), true],
    ['another folder', trusting(elsewhere), false],
    ['a folder inside it', trusting(path.join(r.dir, 'src')), false],
    ['a folder whose name begins the same', trusting(r.dir.slice(0, -1)), false],
    ['a folder that does not exist', trusting(path.join(links, 'gone')), false],
  ];
  for (const [name, global, trusted] of rows) {
    const report = r.quality('commit', { global });
    assert.equal(r.loaded(), trusted, name);
    assert.equal(lintFindings(report, 'eslint').some((f) => ruleName(f) === ADDED), trusted, name);
    assert.ok(lintFindings(report, 'eslint').some((f) => ruleName(f) !== ADDED), `${name}: SoMi's default still applies`);
    assert.equal(report.ignored_config, undefined, name);
  }
});

test('the same setting in the project\'s own config trusts nothing and is reported as ignored', (t) => {
  const r = eslintRepo(t);
  r.write({ '.somi/config.json': JSON.stringify(trusting(r.dir)) });
  const report = r.quality('commit');
  assert.equal(r.loaded(), false);
  assert.ok(report.ignored_config.length > 0 && report.ignored_config.every((i) => i.where === 'project' && /^quality\.lint(\.project_config)?$/.test(i.key)), JSON.stringify(report.ignored_config));
});

test('a project_config of the wrong type, or with a relative path, is ignored and reported, and trusts nothing', (t) => {
  const r = eslintRepo(t);
  const rows = [r.dir, { 0: r.dir }, true, null, [42], [null], ['.'], ['./'], [path.basename(r.dir)], [path.relative(process.cwd(), r.dir)], ['']];
  for (const value of rows) {
    const report = r.quality('commit', { global: { quality: { lint: { project_config: value } } } });
    const name = `project_config ${JSON.stringify(value)}`;
    assert.equal(r.loaded(), false, name);
    assert.deepEqual([...new Set(report.ignored_config?.map((i) => `${i.where} ${i.key}`))], ['global quality.lint.project_config'], name);
    assert.ok(lintFindings(report, 'eslint').length > 0, `${name}: the default stays on`);
  }
});

test('a benchmark reads no project config, trusted or not', (t) => {
  const r = eslintRepo(t);
  const args = ['--benchmark'];
  const expected = placed(lintFindings(r.quality('commit', { args })));
  assert.ok(expected.length > 0, 'a benchmark is linted with the defaults');
  assert.deepEqual(placed(lintFindings(r.quality('commit', { args, global: trusting(r.dir) }))), expected);
  assert.equal(r.loaded(), false);
});

// ------------------------------------------------------------------------------------------------- what each config changes

test('ESLint: where both set a rule the project\'s value wins, it can add one, and every other rule keeps SoMi\'s value', (t) => {
  const bare = lintRepo(t);
  bare.write({ 'src/plant.js': JS_PLANT.text });
  const found = lintFindings(bare.quality('commit', { global: trusting(bare.dir) }), 'eslint');
  assert.deepEqual(placed(found), placed(lintFindings(bare.quality('commit'), 'eslint')), 'trusted with no config present, the default is used alone');
  const { failing, advising, rest } = defaultsOf(found);
  const marker = path.join(tempDir(t), 'loaded');
  const rows = [
    ['eslint.config.mjs', true, {}],
    ['eslint.config.js', true, { 'package.json': '{ "type": "module" }' }],
    ['eslint.config.cjs', false, {}],
  ];
  for (const [file, module, more] of rows) {
    const r = lintRepo(t, { [file]: ESLINT({ marker, module, rules: { [failing]: 'warn', [advising]: 'error' } }), ...more });
    r.write({ 'src/plant.js': JS_PLANT.text });
    const merged = lintFindings(r.quality('commit', { global: trusting(r.dir) }), 'eslint');
    assert.deepEqual([severitiesOf(merged, failing), severitiesOf(merged, advising), severitiesOf(merged, ADDED)], [['warning'], ['error'], ['error']], file);
    assert.deepEqual(without(merged, failing, advising, ADDED), rest, file);
  }
  const off = lintRepo(t, { 'eslint.config.mjs': ESLINT({ marker, rules: { [failing]: 'off' } }) });
  off.write({ 'src/plant.js': JS_PLANT.text });
  const quiet = lintFindings(off.quality('commit', { global: trusting(off.dir) }), 'eslint');
  assert.deepEqual(without(quiet, ADDED), without(found, failing));
});

test('Ruff: ruff.toml, .ruff.toml and [tool.ruff] each turn a rule off and add one, and every other rule keeps SoMi\'s value', (t) => {
  const bare = lintRepo(t);
  bare.write({ 'src/plant.py': PY_PLANT.text });
  const found = lintFindings(bare.quality('commit'), 'ruff');
  const { failing } = defaultsOf(found);
  // A rule about docstrings: the defaults do not report it on the plant, which has none.
  const extra = 'D103';
  assert.deepEqual(severitiesOf(found, extra), []);
  const lint = `ignore = ["${failing}"]\n`;
  const rows = [
    ['ruff.toml', `[lint]\nselect = ["${extra}"]\n${lint}`],
    ['.ruff.toml', `[lint]\nextend-select = ["${extra}"]\n${lint}`],
    ['pyproject.toml', `[project]\nname = "planted"\nversion = "1.0"\n[tool.ruff.lint]\nselect = ["${extra}"]\n${lint}`],
  ];
  for (const [file, text] of rows) {
    const r = lintRepo(t, { [file]: text });
    r.write({ 'src/plant.py': PY_PLANT.text });
    const merged = lintFindings(r.quality('commit', { global: trusting(r.dir) }), 'ruff');
    assert.deepEqual([severitiesOf(merged, failing), severitiesOf(merged, extra).length], [[], 1], file);
    assert.deepEqual(without(merged, extra), without(found, failing), file);
  }
  const none = lintRepo(t, { 'pyproject.toml': '[project]\nname = "planted"\nversion = "1.0"\n' });
  none.write({ 'src/plant.py': PY_PLANT.text });
  assert.deepEqual(placed(lintFindings(none.quality('commit', { global: trusting(none.dir) }), 'ruff')), placed(found), 'a pyproject.toml with no [tool.ruff] is no config');
});

test('Roslynator: .editorconfig and .globalconfig set a diagnostic\'s severity, and suggestion, silent and none are not reported', NEEDS_SDK, (t) => {
  const bare = lintRepo(t);
  bare.write({ 'src/Plant.cs': CS_PLANT.text });
  const found = lintFindings(bare.quality('commit'), 'roslynator');
  const { failing, advising, rest } = defaultsOf(found);
  const severity = (rule, value) => `dotnet_diagnostic.${rule}.severity = ${value}\n`;
  const files = [['.editorconfig', 'root = true\n[*.cs]\n'], ['.globalconfig', 'is_global = true\n']];
  const rows = [
    ['warning', 'error', ['warning'], ['error']],
    ['none', 'suggestion', [], []],
    ['suggestion', 'silent', [], []],
  ];
  for (const [file, head] of files) {
    for (const [first, second, ...expected] of rows) {
      const r = lintRepo(t, { [file]: `${head}${severity(failing, first)}${severity(advising, second)}` });
      r.write({ 'src/Plant.cs': CS_PLANT.text });
      const merged = lintFindings(r.quality('commit', { global: trusting(r.dir) }), 'roslynator');
      assert.deepEqual([severitiesOf(merged, failing), severitiesOf(merged, advising)], expected, `${file}: ${first}, ${second}`);
      assert.deepEqual(without(merged, failing, advising), rest, file);
    }
  }
});

test('clang-tidy: .clang-tidy with compile_commands.json in the root or build/ turns a check off and adds one, and the others stay', NEEDS_CLANG_TIDY, (t) => {
  const env = clangTidyEnv();
  const bare = lintRepo(t);
  bare.write({ 'src/plant.cpp': CPP_PLANT.text });
  const found = lintFindings(bare.quality('commit', { env }), 'clang-tidy');
  const { failing } = defaultsOf(found);
  const extra = 'modernize-use-trailing-return-type';
  assert.deepEqual(severitiesOf(found, extra), []);
  for (const at of ['compile_commands.json', 'build/compile_commands.json']) {
    const r = lintRepo(t, { '.clang-tidy': `Checks: "${extra},-${failing}"\n`, '.gitignore': '.somi/state\n' });
    r.write({ 'src/plant.cpp': CPP_PLANT.text, [at]: JSON.stringify([{ directory: r.dir, file: 'src/plant.cpp', arguments: ['c++', '-std=c++17', '-c', 'src/plant.cpp'] }]) });
    const merged = lintFindings(r.quality('commit', { env, global: trusting(r.dir) }), 'clang-tidy');
    assert.deepEqual([severitiesOf(merged, failing), severitiesOf(merged, extra).length], [[], 1], at);
    assert.deepEqual(without(merged, extra), without(found, failing), at);
  }
});

// ------------------------------------------------------------------------------------------------- a config that breaks

test('a project config that cannot be loaded, or that spoils the linter\'s output, is one lint-failed violation naming the linter', (t) => {
  // [the config, the linter, what the first line of its error says, or null where the request does not say what it is]
  const rows = [
    ['a config that throws', { 'eslint.config.mjs': 'throw new Error("planted config error\\nsecond line");\n' }, /eslint/i, /planted config error/],
    ['a config that is not JavaScript', { 'eslint.config.mjs': 'export default [ {{ ;\n' }, /eslint/i, /\S/],
    ['a config that ends the process', { 'eslint.config.mjs': 'process.exit(0);\n' }, /eslint/i, null],
    ['a config that prints and ends the process', { 'eslint.config.mjs': 'process.stdout.write("not a report");\nprocess.exit(0);\n' }, /eslint/i, null],
    ['a ruff.toml that is not TOML', { 'ruff.toml': 'select = [\n' }, /ruff/i, /\S/],
    ['a ruff.toml with a rule that does not exist', { 'ruff.toml': '[lint]\nselect = ["NOPE999"]\n' }, /ruff/i, /\S/],
  ];
  for (const [name, config, linter, says] of rows) {
    const r = lintRepo(t, config);
    r.write({ 'src/a.js': JS_PLANT.text, 'src/b.js': JS_PLANT.text, 'src/a.py': PY_PLANT.text, 'src/b.py': PY_PLANT.text });
    const report = r.quality('commit', { global: trusting(r.dir) });
    const failed = report.violations.filter((v) => v.rule === 'lint-failed');
    assert.equal(failed.length, 1, name);
    assert.deepEqual(ofRule(report, 'lint-failed').length, 1, name);
    assert.match(JSON.stringify(failed), linter, name);
    if (says) assert.match(failed[0].message, says, name);
    assert.doesNotMatch(failed[0].message, /\n|second line/, `${name}: the first line only`);
    assert.deepEqual([report.ok, report.status], [false, 1], name);
    assert.ok(lintFindings(report).length > 0, `${name}: the other linter still reports`);
  }
});

test('a linter that never ends is stopped with the gate, by the gate\'s own time limit', (t) => {
  const r = lintRepo(t, { 'eslint.config.mjs': 'await new Promise((resolve) => { setTimeout(resolve, 600000); });\nexport default [];\n' });
  r.write({ 'src/a.js': JS_PLANT.text });
  const file = path.join(r.home, 'timeout.json');
  fs.writeFileSync(file, JSON.stringify({ quality: { timeout_seconds: 10, lint: { project_config: [r.dir] } } }));
  const outcome = runQuality(r.dir, { scope: 'commit', env: { ...process.env, ...homeEnv(r.home), SOMI_GLOBAL_CONFIG: file } });
  assert.equal(outcome.timed_out, true, JSON.stringify(outcome));
  assert.match(outcome.error, /did not finish within 10 s/);
});

test('the trusted folder is the repository\'s, not the folder the command runs in', (t) => {
  const r = eslintRepo(t);
  const file = path.join(r.home, 'sub.json');
  fs.writeFileSync(file, JSON.stringify(trusting(r.dir)));
  const report = runCli(path.join(r.dir, 'src'), ['quality', '--scope', 'commit'], { env: { ...homeEnv(r.home), SOMI_GLOBAL_CONFIG: file } }).json;
  assert.equal(r.loaded(), true);
  assert.ok(lintFindings(report, 'eslint').some((f) => ruleName(f) === ADDED));
});

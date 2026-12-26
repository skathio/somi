// Linting in the quality gate, with ESLint for JavaScript and TypeScript and Ruff for Python: what each scope reports, that errors fail and
// warnings advise, that nothing in the repository configures a linter, that a linter that breaks fails the gate, that the shipped files
// are checked before they run, and that only the user's own config turns linting off.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO } from './helpers.mjs';
import { JS_PLANT, PY_PLANT, SCRIPT_PLANTS, assertScopes, assertShape, homeEnv, inAnyFile, lintFindings, lintRepo, ofRule, placed } from './lint-harness.mjs';
import { VENDORED, assertRefusesTampering, breakLinter, pluginCopy, vendoredManifest } from './lint-shipped.mjs';

const CLEAN_JS = 'export const double = (count) => count * 2;\n';
const CLEAN_PY = 'def double(count):\n    return count * 2\n';
const LINTERS = [
  { linter: 'eslint', ext: '.js', plant: JS_PLANT, named: /eslint/i, clean: { 'src/clean.js': CLEAN_JS } },
  { linter: 'ruff', ext: '.py', plant: PY_PLANT, named: /ruff/i, clean: { 'src/clean.py': CLEAN_PY } },
];

for (const row of LINTERS) {
  test(`${row.linter}: a commit and a pull request report added lines only, the whole codebase reports all, errors fail and warnings advise`, (t) => assertScopes(t, row));
}

test('ESLint lints every JavaScript and TypeScript extension, JSX and TSX included', (t) => {
  const r = lintRepo(t);
  const files = Object.entries(SCRIPT_PLANTS).map(([ext, plant], i) => ({ file: `src/plant${i}${ext}`, plant }));
  r.write(Object.fromEntries(files.map(({ file, plant }) => [file, plant.text])));
  const report = r.quality('commit');
  assert.deepEqual(ofRule(report, 'lint-failed'), []);
  for (const { file, plant } of files) assertShape(lintFindings(report, 'eslint').filter((f) => f.file === file), { linter: 'eslint', file, plant });
});

test('clean code has no lint findings, and a file the gate does not score is not linted', (t) => {
  const r = lintRepo(t);
  r.write({ 'src/clean.js': CLEAN_JS, 'src/clean.ts': 'export const double = (count: number): number => count * 2;\n', 'src/clean.py': CLEAN_PY, 'dist/plant.js': JS_PLANT.text, 'docs/plant.py': PY_PLANT.text });
  const report = r.quality('commit');
  assert.deepEqual([placed(lintFindings(report)), report.ok, report.status], [[], true, 0]);
  assert.deepEqual(report.skipped.map((s) => s.file).sort(), ['dist/plant.js', 'docs/plant.py']);
});

// ------------------------------------------------------------------------------------------------- nothing in the repository counts

test('no lint config in the repository is read, and none of its code runs', (t) => {
  const OFF = Object.keys(JS_PLANT.habits).map((rule) => `'${rule}': 'off'`).join(', ');
  const ESLINT = (marker) => `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(marker)}, 'loaded');\nexport default [{ ignores: ['nothing'] }, { rules: { ${OFF}, 'no-restricted-syntax': ['error', 'FunctionDeclaration'] } }];\n`;
  const RUFF = 'exclude = ["src"]\n[lint]\nselect = ["D103"]\nignore = ["E", "F", "B", "SIM"]\n';
  const bare = lintRepo(t);
  bare.write({ 'src/plant.js': JS_PLANT.text, 'src/plant.py': PY_PLANT.text });
  const expected = placed(lintFindings(bare.quality('commit')));
  assert.ok(expected.some((f) => f.includes('lint:eslint/')) && expected.some((f) => f.includes('lint:ruff/')), expected.join('\n'));
  const marker = path.join(bare.home, 'config-was-loaded');
  const rows = [
    { 'eslint.config.mjs': ESLINT(marker) },
    { 'eslint.config.js': ESLINT(marker), 'package.json': '{ "type": "module" }' },
    { '.eslintrc.json': JSON.stringify({ root: true, rules: { eqeqeq: 'off', 'no-eval': 'off' } }), 'package.json': JSON.stringify({ eslintConfig: { rules: { 'no-var': 'off' } }, eslintIgnore: ['src'] }), '.eslintignore': 'src\n' },
    { 'ruff.toml': RUFF },
    { '.ruff.toml': RUFF },
    { 'pyproject.toml': '[tool.ruff]\nexclude = ["src"]\n[tool.ruff.lint]\nselect = ["D103"]\nignore = ["E", "F", "B", "SIM"]\n' },
    { 'src/ruff.toml': RUFF, 'src/eslint.config.mjs': ESLINT(marker) },
  ];
  for (const config of rows) {
    const r = lintRepo(t, config);
    r.write({ 'src/plant.js': JS_PLANT.text, 'src/plant.py': PY_PLANT.text });
    for (const args of [[], ['--benchmark']]) assert.deepEqual(placed(lintFindings(r.quality('commit', { args }))), expected, `${Object.keys(config).join(', ')} ${args}`);
    assert.equal(fs.existsSync(marker), false, `${Object.keys(config).join(', ')} was not loaded`);
  }
});

test('an inline comment that sets ESLint rules changes nothing', (t) => {
  const r = lintRepo(t);
  const off = Object.keys(JS_PLANT.habits).map((rule) => `${rule}: "off"`).join(', ');
  r.write({ 'src/plain.js': JS_PLANT.text, 'src/inline.js': `${JS_PLANT.text}/* eslint ${off} */\n/* eslint no-restricted-syntax: ["error", "FunctionDeclaration"] */\n` });
  const found = lintFindings(r.quality('commit'), 'eslint');
  const last = JS_PLANT.text.split('\n').length - 1;
  const of = (file) => inAnyFile(found.filter((f) => f.file === file && f.line <= last));
  assert.ok(of('src/plain.js').length > 0);
  assert.deepEqual(of('src/inline.js'), of('src/plain.js'));
});

// ------------------------------------------------------------------------------------------------- a linter that breaks

test('a linter that crashes, or whose output is no report, is one lint-failed violation that names it, and the other linter still reports', (t) => {
  for (const [how, { linter, named }] of ['crash', 'garbage'].flatMap((h) => LINTERS.map((l) => [h, l]))) {
    const plugin = pluginCopy(t);
    breakLinter(plugin, named, how);
    const r = lintRepo(t);
    r.write({ 'src/a.js': JS_PLANT.text, 'src/b.js': JS_PLANT.text, 'src/a.py': PY_PLANT.text, 'src/b.py': PY_PLANT.text });
    const report = r.quality('commit', { plugin });
    const failed = JSON.stringify(ofRule(report, 'lint-failed'));
    assert.deepEqual(report.violations.filter((v) => v.rule === 'lint-failed').length, 1, `${linter}, ${how}: ${failed}`);
    assert.match(failed, named);
    if (how === 'crash') assert.match(failed, /planted crash/, `${linter}: the first line of its error`);
    assert.doesNotMatch(failed, /second line/, 'only the first line of the error');
    assert.deepEqual([report.ok, report.status], [false, 1]);
    assert.deepEqual(lintFindings(report, linter), []);
    const other = LINTERS.find((l) => l.linter !== linter);
    assert.ok(lintFindings(report, other.linter).length > 0, `${other.linter} still reports`);
  }
});

test('a linter that never ends is stopped with the gate, by the gate\'s own time limit', async (t) => {
  for (const { linter, named, ext, plant } of LINTERS) {
    const plugin = pluginCopy(t);
    breakLinter(plugin, named, 'hang');
    const r = lintRepo(t);
    r.write({ [`src/a${ext}`]: plant.text });
    const file = path.join(r.home, 'timeout.json');
    fs.writeFileSync(file, JSON.stringify({ quality: { timeout_seconds: 10 } }));
    const { runQuality } = await import(pathToFileURL(path.join(plugin, 'scripts', 'lib', 'quality', 'run.mjs')).href);
    const outcome = runQuality(r.dir, { scope: 'commit', env: { ...process.env, ...homeEnv(r.home), SOMI_GLOBAL_CONFIG: file } });
    assert.equal(outcome.timed_out, true, `${linter}: ${JSON.stringify(outcome)}`);
    assert.match(outcome.error, /did not finish within 10 s/, linter);
  }
});

// ------------------------------------------------------------------------------------------------- what ships

test('every shipped linter file is in the hash manifest with its version and licence, and the licence texts ship too', () => {
  const files = vendoredManifest();
  const onDisk = fs.readdirSync(path.join(REPO, VENDORED), { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.relative(path.join(REPO, VENDORED), path.join(e.parentPath, e.name)).split(path.sep).join('/'));
  for (const [name, entry] of Object.entries(files)) {
    assert.ok(onDisk.includes(name), `${name} exists`);
    assert.match(entry.sha256, /^[0-9a-f]{64}$/, name);
    for (const key of ['version', 'license']) assert.ok(typeof entry[key] === 'string' && entry[key] !== '', `${name}: ${key}`);
  }
  const runs = onDisk.filter((f) => /\.([cm]?js|wasm|dll|exe|node)$/i.test(f) || !path.basename(f).includes('.'));
  for (const f of runs.filter((x) => !/licen[sc]e|notice/i.test(x))) assert.ok(Object.hasOwn(files, f), `${f} can run and is in the manifest`);
  assert.ok(onDisk.some((f) => /licen[sc]e/i.test(f)), 'the licence texts are beside the linters');
});

for (const { linter, named, clean } of LINTERS) {
  test(`${linter}: a shipped file that does not match the manifest is refused`, (t) => assertRefusesTampering(t, { named, files: clean }));
}

// ------------------------------------------------------------------------------------------------- the setting

const PLANTED = { 'src/plant.js': JS_PLANT.text, 'src/plant.py': PY_PLANT.text };
const lintKeys = (report) => (report.ignored_config ?? []).map((i) => [i.where, i.key]);

test('quality.lint.enabled in the global config turns linting off at every scope, and a wrong type keeps it on and is reported', (t) => {
  const r = lintRepo(t);
  r.write(PLANTED);
  // [the global quality.lint, whether linting is on, the key reported as ignored]
  const rows = [
    [undefined, true, null],
    [{}, true, null],
    [{ enabled: true }, true, null],
    [{ enabled: false }, false, null],
    [{ enabled: 'false' }, true, 'quality.lint.enabled'],
    [{ enabled: 0 }, true, 'quality.lint.enabled'],
    [{ enabled: null }, true, 'quality.lint.enabled'],
    [null, true, 'quality.lint'],
    ['off', true, 'quality.lint'],
    [false, true, 'quality.lint'],
    [[], true, 'quality.lint'],
  ];
  for (const [lint, on, ignored] of rows) {
    const report = r.quality('commit', { global: { quality: { lint } } });
    assert.equal(lintFindings(report).length > 0, on, `quality.lint ${JSON.stringify(lint)}`);
    assert.deepEqual(lintKeys(report), ignored ? [['global', ignored]] : [], `quality.lint ${JSON.stringify(lint)}`);
  }
  for (const scope of ['pr', 'repo']) assert.deepEqual(lintFindings(r.quality(scope, { global: { quality: { lint: { enabled: false } } } })), [], scope);
});

test('quality.lint in a project\'s config is ignored and reported, whatever it says', (t) => {
  const r = lintRepo(t);
  r.write(PLANTED);
  const expected = placed(lintFindings(r.quality('commit')));
  assert.ok(expected.length > 0);
  for (const lint of [{ enabled: false }, { enabled: true }, { enabled: 'no' }, false]) {
    r.write({ '.somi/config.json': JSON.stringify({ quality: { lint } }) });
    const report = r.quality('commit');
    assert.deepEqual(placed(lintFindings(report)), expected, JSON.stringify(lint));
    const keys = lintKeys(report);
    assert.ok(keys.length > 0 && keys.every(([where, key]) => where === 'project' && /^quality\.lint(\.enabled)?$/.test(key)), `${JSON.stringify(lint)}: ${JSON.stringify(keys)}`);
  }
  r.write({ '.somi/config.json': JSON.stringify({ quality: { lint: { enabled: true } } }) });
  assert.deepEqual(lintFindings(r.quality('commit', { global: { quality: { lint: { enabled: false } } } })), [], 'a project cannot turn it back on either');
});

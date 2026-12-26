// How the gate reads files for its linters: code a linter cannot follow, comments that switch a rule off, files with no fixed module type,
// and that nothing on the machine is loaded into a linter. Also what a person sees of a finding, and settings that do not exist.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveLint } from '../scripts/lib/quality/lint-settings.mjs';
import { resolveLimits } from '../scripts/lib/quality/limits.mjs';
import { describeAll } from '../scripts/lib/quality/run.mjs';
import { lintFindings, lintRepo, ofRule, placed, ruleName } from './lint-harness.mjs';

const LOOSE = 'export const same = (a, b) => a == b;\n';
const rulesIn = (report, file) => lintFindings(report).filter((f) => f.file === file).map(ruleName);
const unreadable = (report) => ofRule(report, 'unanalyzed').map((f) => `${f.severity} ${f.file}:${f.line}`);

test('code a linter cannot follow is unanalyzed: a warning in a project, a failure in a benchmark, and only listed where the change did not add it', (t) => {
  // tree-sitter reads a return outside a function in a module, and Python 2's print statement. ESLint and Ruff do not.
  const broken = { 'src/a.js': 'export const one = 1;\nif (one) return;\n', 'src/a.py': 'one = 1\nprint "one"\n' };
  const r = lintRepo(t);
  r.write({ ...broken, 'src/b.js': LOOSE });
  const project = r.quality('commit');
  assert.deepEqual(unreadable(project), ['warning src/a.js:2', 'warning src/a.py:2']);
  assert.match(project.unanalyzed.find((u) => u.file === 'src/a.js').reason, /ESLint could not read line 2/);
  assert.match(project.unanalyzed.find((u) => u.file === 'src/a.py').reason, /Ruff could not read line 2/);
  assert.deepEqual([project.ok, ofRule(project, 'lint-failed')], [true, []], 'the linter did not fail');
  assert.deepEqual(rulesIn(project, 'src/b.js'), ['eqeqeq'], 'the other files are still linted');
  const benchmark = r.quality('commit', { args: ['--benchmark'] });
  assert.deepEqual([benchmark.ok, unreadable(benchmark)], [false, ['error src/a.js:2', 'error src/a.py:2']]);

  const old = lintRepo(t, broken);
  old.write(Object.fromEntries(Object.entries(broken).map(([file, text]) => [file, text.replace('= 1', '= 2')])));
  const later = old.quality('commit', { args: ['--benchmark'] });
  assert.deepEqual(unreadable(later), []);
  assert.deepEqual(later.unanalyzed.map((u) => u.file).sort(), ['src/a.js', 'src/a.py']);
  assert.deepEqual(old.quality('repo').unanalyzed.map((u) => u.file).sort(), ['src/a.js', 'src/a.py']);
});

test('code nested too deeply for a linter is unanalyzed, fails no linter, and the next file is still linted', (t) => {
  const r = lintRepo(t);
  const chain = (link, n) => `x = ${link.repeat(n)}1\n`;
  r.write({ 'src/a1.py': chain('(', 0).replace('1', `${'('.repeat(20000)}1${')'.repeat(20000)}`), 'src/a2.py': chain('1 + ', 60000), 'src/a3.js': chain('1 + ', 60000), 'src/z.py': 'def same(a):\n    return a == None\n', 'src/z.js': LOOSE });
  const report = r.quality('commit');
  assert.deepEqual(ofRule(report, 'lint-failed'), []);
  assert.deepEqual(report.unanalyzed.map((u) => u.file).sort(), ['src/a1.py', 'src/a2.py', 'src/a3.js'], 'each file is named once');
  assert.deepEqual([rulesIn(report, 'src/z.py'), rulesIn(report, 'src/z.js')], [['E711'], ['eqeqeq']]);
});

test('a comment that switches a rule off for a line holds, and the gate asks an added one for its reason', (t) => {
  const r = lintRepo(t);
  const js = (comment) => `${comment}\n${LOOSE}`;
  const py = (comment) => `def same(a):\n    return a == None  ${comment}\n`;
  r.write({ 'src/reasoned.js': js('// eslint-disable-next-line eqeqeq -- null and undefined are one here'), 'src/bare.js': js('// eslint-disable-next-line eqeqeq'), 'src/reasoned.py': py('# noqa: E711'), 'src/bare.py': py('# noqa') });
  const report = r.quality('commit');
  assert.deepEqual(placed(lintFindings(report)), []);
  assert.deepEqual(ofRule(report, 'suppression').map((f) => f.file).sort(), ['src/bare.js', 'src/bare.py']);
  assert.equal(ofRule(r.quality('commit', { args: ['--benchmark'] }), 'suppression').length, 4, 'a benchmark takes no reason');
});

test('every form of comment Ruff obeys is a suppression, reasoned only when it names its rule for less than the whole file', (t) => {
  // [comment, whether it opens the file and not the line it is on, whether it is reasoned]
  const rows = [
    ['# NOQA', false, false], ['# NoQA', false, false], ['# why # NOQA', false, false], ['# a\u2028# noqa', false, false], ['#\u0085noqa', false, false], ['# NOQA:E711', false, true], ['# noqa: E711', false, true],
    ['# ruff: ignore[E711]', false, true], ['#ruff : ignore [E711, E712] why', false, true], ['# why # ruff: ignore[E711]', false, true], ['# ruff: ignore[F401] # NOQA', false, false],
    ['# ruff: disable[E711]', true, true],
    ['# ruff: file-ignore[E711]', true, false], ['# ruff: NOQA', true, false], ['# ruff : noqa: E711', true, false], ['# why # ruff: noqa', true, false], ['# flake8 : NOQA', true, false],
  ];
  const files = Object.fromEntries(rows.map(([comment, opens], i) => [`src/f${i}.py`, `${opens ? `${comment}\n` : ''}def same${i}(a):\n    return a == None  ${opens ? '' : comment}\n`]));
  const comments = (report) => ofRule(report, 'suppression').map((f) => rows[Number(/\d+/.exec(f.file))][0]).sort();
  const r = lintRepo(t);
  r.write({ ...files, 'src/prose.py': '# Ruff can ignore a rule, and noqa is its word for it.\n# ruff: enable[E711]\none = 1\n' });
  const project = r.quality('commit');
  assert.deepEqual(placed(lintFindings(project)), [], 'Ruff obeys each of them');
  assert.deepEqual(comments(project), rows.filter(([, , reasoned]) => !reasoned).map(([comment]) => comment).sort());
  assert.deepEqual(comments(r.quality('commit', { args: ['--benchmark'] })), rows.map(([comment]) => comment).sort(), 'a benchmark takes no reason');
});

test('a comment that switches off a rule of a plugin SoMi does not ship is not a finding', (t) => {
  const r = lintRepo(t);
  r.write({ 'src/a.js': '// eslint-disable-next-line react-hooks/exhaustive-deps -- the effect runs once on purpose\nexport const one = 1;\n' });
  assert.deepEqual(placed(lintFindings(r.quality('commit'))), []);
});

test('a .js file is linted as a module or as a script, whichever it is', (t) => {
  const r = lintRepo(t);
  r.write({ 'src/module.js': LOOSE, 'src/script.js': 'const ready = require("./ready");\nif (ready == 1) return;\nmodule.exports = ready;\n' });
  const report = r.quality('commit');
  assert.deepEqual([report.unanalyzed, rulesIn(report, 'src/module.js'), rulesIn(report, 'src/script.js')], [[], ['eqeqeq'], ['eqeqeq']]);
});

test('a benchmark lints with linting turned off in the config, and lints a file in a folder a project skips', (t) => {
  const r = lintRepo(t);
  r.write({ 'examples/a.js': LOOSE, 'node_modules/a.js': LOOSE });
  const global = { quality: { lint: { enabled: false } } };
  const report = r.quality('commit', { args: ['--benchmark'], global });
  assert.deepEqual([rulesIn(report, 'examples/a.js'), rulesIn(report, 'node_modules/a.js')], [['eqeqeq'], ['eqeqeq']]);
  assert.deepEqual(placed(lintFindings(r.quality('commit', { global }))), []);
});

test('no package in the repository is loaded into a linter', (t) => {
  // The bundled debug package looks for supports-color, and typescript-eslint for typescript.
  const planted = (name) => ({ [`node_modules/${name}/package.json`]: `{ "name": "${name}", "main": "index.js" }`, [`node_modules/${name}/index.js`]: 'throw new Error("a package of the repository ran");\n' });
  const r = lintRepo(t, { '.gitignore': 'node_modules\n.somi/state\n', ...planted('supports-color'), ...planted('typescript'), ...planted('eslint') });
  r.write({ 'src/a.ts': LOOSE.replace('(a, b)', '(a: number, b: number)') });
  const report = r.quality('commit', { env: { DEBUG: '*' } });
  assert.deepEqual([rulesIn(report, 'src/a.ts'), ofRule(report, 'lint-failed')], [['eqeqeq'], []]);
});

test('a finding is shown with its rule, its place and its message', (t) => {
  const r = lintRepo(t);
  r.write({ 'src/a.js': LOOSE });
  const [line] = describeAll(lintFindings(r.quality('commit')), 'commit');
  assert.match(line, /^lint:eslint\/eqeqeq src\/a\.js:1: Expected '==='/);
});

test('a lint setting that does not exist is reported, and quality.lint is no limit of its own', () => {
  const keys = (files) => resolveLimits(files).ignored.map((i) => `${i.where} ${i.key}`);
  assert.deepEqual(resolveLint({}), { lint: { enabled: true, project_config: [] }, ignored: [] });
  assert.deepEqual(keys({ global: { quality: { lint: { enabled: false } } } }), []);
  assert.deepEqual(keys({ global: { quality: { lint: { enable: false, constructor: 1 } } } }), ['global quality.lint.enable', 'global quality.lint.constructor']);
  assert.equal(resolveLint({ global: { quality: { lint: { enable: false } } } }).lint.enabled, true);
  assert.deepEqual(keys({ global: { quality: { pr: { lint: { enabled: false } } } } }), ['global quality.pr.lint'], 'linting is not set per scope');
  assert.deepEqual(keys({ project: { quality: { lint: null } } }), ['project quality.lint']);
});

test('a directive in an HTML comment, which a script may hold and the gate reads as no suppression, switches nothing off', (t) => {
  const r = lintRepo(t);
  const rows = {
    'src/same.js': 'var x = 1; <!-- eslint-disable-line\nmodule.exports = x;\n',
    'src/next.cjs': '<!-- eslint-disable-next-line\nvar x = 1;\nmodule.exports = x;\n',
    'src/close.js': 'let y = 2;\n--> eslint-disable-next-line\nvar x = 1;\nmodule.exports = x + y;\n',
  };
  r.write({ ...rows, 'src/kept.cjs': '/* eslint-disable-next-line no-var -- a global on purpose */\nvar x = 1; // eslint-disable-line no-var -- and here too\nmodule.exports = x;\n' });
  for (const args of [[], ['--benchmark']]) {
    const report = r.quality('commit', { args });
    for (const file of Object.keys(rows)) assert.ok(rulesIn(report, file).includes('no-var'), `${file} ${args}`);
    assert.ok(!rulesIn(report, 'src/kept.cjs').includes('no-var'), 'a real comment still switches its rule off');
  }
});

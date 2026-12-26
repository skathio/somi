// quality/lint-eslint.mjs: JavaScript and TypeScript, linted by the vendored ESLint with typescript-eslint. The rules are the ones in
// scripts/vendor/linters/eslint/defaults.json: `rules` for every file, and `typescript` over them for TypeScript. ESLint's part that finds
// config files and plugins is not shipped, so nothing in the repository can configure it, unless the user trusts its config: then
// lint-eslint-project.mjs puts that over these rules.

import path from 'node:path';
import { projectConfigs } from './lint-eslint-project.mjs';
import { lintEach } from './lint-files.mjs';
import { lintInThread } from './lint-thread.mjs';

const DEFAULTS = 'eslint/defaults.json';
const BUNDLE = 'eslint/eslint.cjs';
const TYPESCRIPT = 'eslint/typescript.js';
const isTypeScript = (file) => /\.[cm]?tsx?$/i.test(file);

export const ESLINT = Object.freeze({
  name: 'eslint',
  title: 'ESLint',
  languages: new Set(['javascript', 'typescript', 'tsx']),
  // TypeScript is most of the bytes to check and load, so it is left out when no file needs it.
  run: (files, root) => lintInThread('eslint', { vendored: [DEFAULTS, BUNDLE, ...(files.some((f) => isTypeScript(f.file)) ? [TYPESCRIPT] : [])], files, root }),
});

function configsFor(eslint, defaults) {
  const common = { linterOptions: { reportUnusedDisableDirectives: 'off' }, rules: defaults.rules };
  const script = (sourceType) => [{ ...common, files: ['**/*.{js,mjs,cjs,jsx}'], languageOptions: { sourceType, parserOptions: { ecmaFeatures: { jsx: true } } } }];
  const typed = () => {
    const { parser, plugin } = eslint.typescript();
    return [{ ...common, files: ['**/*.{ts,tsx,mts,cts}'], languageOptions: { parser }, plugins: { '@typescript-eslint': plugin }, rules: { ...defaults.rules, ...defaults.typescript } }];
  };
  const [module, commonjs] = [script('module'), script('commonjs')];
  let typescript = null;
  /** The configs to try on a file, in order: a .js file may be either kind of module, and is the second when it cannot be read as the first. */
  return (ext) => {
    if (isTypeScript(ext)) {
      typescript ??= typed();
      return [typescript];
    }
    if (ext === '.cjs') return [commonjs];
    return ext === '.mjs' ? [module] : [module, commonjs];
  };
}

// ESLint is given a made-up name with the file's extension, since its own patterns leave some folders out by name.
const alone = (linter, configs, ext) => configs.map((config) => ({ linter, config, filename: isTypeScript(ext) ? `file${ext}` : 'file.js', rules: config[0].rules }));

// The messages of the first way to lint a text that can read it, or the first one's. A comment that switches off a rule of a plugin that is
// not there makes ESLint report that rule as missing, which says nothing about the code.
function messagesOf(ways, text) {
  let first = null;
  for (const { linter, config, filename, rules } of ways) {
    const messages = linter.verify(text, config, { filename });
    if (!messages.some((m) => m.fatal)) return messages.filter((m) => !m.ruleId || Object.hasOwn(rules, m.ruleId));
    first ??= messages;
  }
  return first;
}

function readMessages(messages) {
  const fatal = messages.find((m) => m.fatal);
  if (fatal) return { fatal: { line: fatal.line ?? 1, message: fatal.message } };
  // Without a rule's name an error is ESLint's own, and a warning is about a comment that a project's config gives no effect.
  const failure = messages.find((m) => !m.ruleId && m.severity === 2);
  if (failure) throw new Error(failure.message);
  return { findings: messages.filter((m) => m.ruleId).map((m) => ({ line: m.line, rule: m.ruleId, severity: m.severity === 2 ? 'error' : 'warning', message: m.message })) };
}

/** ESLint's report on `files`, in the worker thread. */
export async function lintWithEslint({ load, json }, files, root) {
  const eslint = load(BUNDLE, { typescript: () => load(TYPESCRIPT) });
  // A comment that sets rules, as /* eslint eqeqeq: "off" */ does, is config from the repository and is not read. One that switches a rule
  // off for some lines, as eslint-disable-line does, still holds: the gate's suppression rule already asks an added one for its reason.
  eslint.SourceCode.prototype.applyInlineConfig = () => ({ configs: [], problems: [] });
  // In a script <!-- and --> open a comment too, and the gate reads no suppression there, so a directive in one does nothing.
  const { getInlineConfigNodes } = eslint.SourceCode.prototype;
  eslint.SourceCode.prototype.getInlineConfigNodes = function written() {
    return getInlineConfigNodes.call(this).filter((comment) => /^\/[/*]/.test(this.getText(comment)));
  };
  const linter = new eslint.Linter();
  const configsOf = configsFor(eslint, json(DEFAULTS));
  const project = root ? await projectConfigs(eslint, files, root) : () => null;
  return lintEach(ESLINT.title, files, (file, text) => {
    const ext = path.extname(file).toLowerCase();
    const configs = configsOf(ext);
    return readMessages(messagesOf(project(file, configs) ?? alone(linter, configs, ext), text));
  });
}

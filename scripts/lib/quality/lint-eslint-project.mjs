// quality/lint-eslint-project.mjs: a trusted repository's ESLint flat config over SoMi's rules, in the worker thread. Loading it runs it, and
// the plugins it imports are the repository's own. ESLint matches a file against the config as it would itself, and a file the config
// ignores or does not match keeps SoMi's rules alone.

import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { badConfig, configsAbove } from './lint-project.mjs';

// The names ESLint looks for, in its order. Node itself loads the TypeScript ones, and an old Node that cannot fails the linter and says so.
const NAMES = ['js', 'mjs', 'cjs', 'ts', 'mts', 'cts'].map((ext) => `eslint.config.${ext}`);
const TYPED = '@typescript-eslint';
// These report comments rather than code, under no rule's name.
const LAST = { linterOptions: { reportUnusedDisableDirectives: 'off', reportUnusedInlineConfigs: 'off' } };

/**
 * SoMi's config for one file without the rules the project sets for it. ESLint would otherwise keep SoMi's options where the project gives
 * only a severity. It takes one copy of a plugin, so where the project has typescript-eslint, SoMi's rules run from the project's.
 */
function underneath(ours, theirs) {
  const plugin = ours.plugins && theirs.plugins?.[TYPED];
  const inPlugin = (rule) => !plugin || !rule.startsWith(`${TYPED}/`) || Object.hasOwn(plugin.rules ?? {}, rule.slice(TYPED.length + 1));
  const rules = Object.fromEntries(Object.entries(ours.rules).filter(([rule]) => !Object.hasOwn(theirs.rules ?? {}, rule) && inPlugin(rule)));
  return { ...ours, ...(plugin ? { plugins: { [TYPED]: plugin } } : {}), rules };
}

async function loadConfig({ Linter, FlatConfigArray }, config) {
  const basePath = path.dirname(config);
  const exported = await (await import(pathToFileURL(config).href)).default;
  const project = [exported].flat(Infinity);
  const arrayOf = (configs) => new FlatConfigArray(configs, { basePath }).normalizeSync();
  const own = arrayOf(project);
  const linter = new Linter({ cwd: basePath });
  const merged = new Map();
  /** What to lint a file with, for each of SoMi's configs to try on it, or null when the project's config does not hold for the file. */
  return (filename, configs) => {
    const theirs = own.getConfig(filename);
    if (!theirs) return null;
    // ESLint gives files that match the same parts of a config one object, so a merged config is made once for them all.
    if (!merged.has(theirs)) merged.set(theirs, new Map());
    const made = merged.get(theirs);
    return configs.map((ours) => {
      if (!made.has(ours)) made.set(ours, arrayOf([underneath(ours[0], theirs), ...project, LAST]));
      const array = made.get(ours);
      return { linter, config: array, filename, rules: array.getConfig(filename).rules };
    });
  };
}

/** Loads the config of each file that has one: (file, configs) => what to lint it with, or null for SoMi's rules alone. */
export async function projectConfigs(eslint, files, root) {
  const nearest = new Map(files.map(({ file }) => [file, configsAbove(root, file, NAMES)[0]]));
  const loaded = new Map();
  for (const config of new Set([...nearest.values()].filter(Boolean))) {
    try { loaded.set(config, await loadConfig(eslint, config)); } catch (e) { throw badConfig(root, config, e); }
  }
  return (file, configs) => loaded.get(nearest.get(file))?.(path.join(root, file), configs) ?? null;
}

// quality/lint-settings.mjs: whether the gate lints what it scores, from the user's own config. quality.lint in the global file is the only
// one read: a project's config is cloned input, so it can neither turn linting off nor change what is linted, and one that tries is
// reported. A value of the wrong type is reported too, and keeps the default.
//
// project_config lists the folders whose repositories may set lint rules of their own. An ESLint config is a program, so what a clone holds
// must not be able to switch that on. A path that is not absolute would mean another folder wherever SoMi runs, so it is left out and
// reported, and the other folders in the list still count.

import path from 'node:path';

/** Linting as it is with nothing set, and always in a benchmark. */
export const LINT_DEFAULTS = Object.freeze({ enabled: true, project_config: Object.freeze([]) });

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function readFolders(value) {
  if (!Array.isArray(value)) return { reason: 'not a list of absolute folder paths' };
  const folders = value.filter((v) => typeof v === 'string' && path.isAbsolute(v));
  return { value: folders, ...(folders.length < value.length ? { reason: 'each folder must be an absolute path, and what is not one is left out' } : {}) };
}
/** Each setting's reader: { value, reason }, with a value where one can be used and a reason where some of it cannot. */
const SETTINGS = Object.freeze({
  enabled: (value) => (typeof value === 'boolean' ? { value } : { reason: 'not true or false' }),
  project_config: readFolders,
});

/** { lint: { enabled, project_config }, ignored } from both files. */
export function resolveLint({ global = {}, project = {} } = {}) {
  const lint = { ...LINT_DEFAULTS };
  const ignored = [];
  const ignore = (where, key, reason) => ignored.push({ where, key, reason });
  const own = global?.quality?.lint;
  if (own !== undefined && !isObject(own)) ignore('global', 'quality.lint', 'not an object of lint settings');
  for (const [name, set] of Object.entries(isObject(own) ? own : {})) {
    const { value, reason } = Object.hasOwn(SETTINGS, name) ? SETTINGS[name](set) : { reason: 'not a lint setting' };
    if (value !== undefined) lint[name] = value;
    if (reason) ignore('global', `quality.lint.${name}`, reason);
  }
  if (project?.quality?.lint !== undefined) ignore('project', 'quality.lint', 'linting is set in your own global config only');
  return { lint, ignored };
}

// quality/lint-ruff-project.mjs: a trusted repository's Ruff config over SoMi's rules, in the worker thread. The WebAssembly build takes one
// set of options and never learns a file's path, so what Ruff does with config files and paths is done here: finding the nearest one,
// following `extend`, and matching the files it excludes, which keep SoMi's rules alone, and those it ignores some rules for.
//
// In one set of options an exact code beats a prefix, so SoMi's E711 would outlast a project's `ignore = ["E"]`. SoMi's rules and the
// project's are therefore checked apart, each without what the project ignores after it, and what is found is put together.

import fs from 'node:fs';
import path from 'node:path';
import { badConfig, configsAbove } from './lint-project.mjs';
import { matches, matchesOrNot } from './ruff-globs.mjs';

const NAMES = ['.ruff.toml', 'ruff.toml', 'pyproject.toml'];
const PYPROJECT = 'pyproject.toml';
const SELECT = ['select', 'extend-select'];
const IGNORE = ['ignore', 'extend-ignore'];
const PER_FILE = ['per-file-ignores', 'extend-per-file-ignores'];
const EXCLUDE = ['exclude', 'extend-exclude'];
// What this file does itself, and the version of Ruff, which is SoMi's.
const READ_HERE = [...SELECT, ...IGNORE, ...PER_FILE, ...EXCLUDE, 'extend', 'required-version'];
const NEWEST_PYTHON = 14;

const isTable = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const without = (table, keys) => Object.fromEntries(Object.entries(table).filter(([key]) => !keys.includes(key)));
/** `over`'s values on top of `under`'s, table by table. */
const merged = (under, over) => Object.entries(over).reduce((all, [key, value]) => ({ ...all, [key]: isTable(value) && isTable(all[key]) ? merged(all[key], value) : value }), under);

/** One config file as { file, dir, top, lint }, with the lint settings an older config holds at its top beside the rest, or null for a pyproject.toml that has none of Ruff's. */
function readLayer(toml, file) {
  const read = toml.parse(fs.readFileSync(file, 'utf8'));
  const top = path.basename(file) === PYPROJECT ? read.tool?.ruff : read;
  if (!top) return null;
  const older = Object.fromEntries([...SELECT, ...IGNORE, ...PER_FILE].filter((key) => Object.hasOwn(top, key)).map((key) => [key, top[key]]));
  return { file, dir: path.dirname(file), top, lint: { ...older, ...top.lint } };
}

/** A config and those it extends, the one that starts from none first. */
function layersOf(toml, file, seen = []) {
  if (seen.includes(file)) throw new Error('it extends itself');
  const layer = readLayer(toml, file);
  if (!layer) return [];
  const parent = layer.top.extend;
  return [...(parent ? layersOf(toml, path.resolve(layer.dir, parent), [...seen, file]) : []), layer];
}

// Ruff takes the oldest Python a project supports from its pyproject.toml when no target-version is set.
function targetVersion(toml, dir) {
  const file = path.join(dir, PYPROJECT);
  const needs = fs.existsSync(file) ? toml.parse(fs.readFileSync(file, 'utf8')).project?.['requires-python'] : null;
  const minor = Number(/(?:>=|~=|==)\s*3\.(\d+)/.exec(needs ?? '')?.[1] ?? NEWEST_PYTHON);
  return minor < NEWEST_PYTHON ? { 'target-version': `py3${Math.max(minor, 7)}` } : {};
}

const listed = (table, keys) => keys.flatMap((key) => table[key] ?? []);

function perFileIgnores(layers, root, file) {
  return layers.flatMap(({ dir, lint }) => PER_FILE.flatMap((key) => Object.entries(lint[key] ?? {}))
    .filter(([glob]) => matchesOrNot(glob, path.relative(dir, path.join(root, file)).replaceAll(path.sep, '/'))).flatMap(([, rules]) => rules));
}

function isExcluded(layers, root, file) {
  return layers.some(({ dir, top, lint }) => {
    const parts = path.relative(dir, path.join(root, file)).split(path.sep);
    const paths = parts.map((_, i) => parts.slice(0, i + 1).join('/'));
    return [...listed(top, EXCLUDE), ...listed(lint, EXCLUDE)].some((glob) => paths.some((p) => matches(glob, p)));
  });
}

/** The checks one config asks for, each the options to make a Ruff with and the rules left out of it: SoMi's rules, then the project's. */
function checksFor(toml, layers, ours) {
  const settings = layers.reduce((all, { top, lint }) => merged(all, { ...without(top, READ_HERE), lint: without(lint, READ_HERE) }), merged(ours, targetVersion(toml, layers.at(-1).dir)));
  // A `select` starts the project's own rules afresh, as it does in Ruff, so those of a config it extends no longer hold.
  const from = Math.max(0, layers.findLastIndex(({ lint }) => lint.select));
  const own = layers.map(({ lint }, i) => ({ lint, ignored: layers.slice(i + 1).flatMap((l) => listed(l.lint, IGNORE)) })).slice(from);
  const project = own.map(({ lint, ignored }) => ({ select: { select: [], ...Object.fromEntries([...SELECT, ...IGNORE].filter((key) => lint[key]).map((key) => [key, lint[key]])) }, ignored }));
  return [...project, { select: { select: ours.lint.select }, ignored: layers.flatMap(({ lint }) => listed(lint, IGNORE)) }]
    .map(({ select, ignored }) => ({ settings: { ...settings, lint: { ...settings.lint, ...select } }, ignored }));
}

const withIgnored = ({ settings, ignored }, more) => {
  const all = [...new Set([...ignored, ...more])];
  return all.length === 0 ? settings : { ...settings, lint: { ...settings.lint, 'per-file-ignores': { '*': all } } };
};

/** (file) => the options of each check to run on it, or null for SoMi's rules alone. `ours` is what a file with no config is checked with. */
export function projectSettings({ toml, usable }, { files, root, ours }) {
  const loaded = new Map();
  const load = (config) => {
    if (loaded.has(config)) return loaded.get(config);
    try {
      const layers = layersOf(toml, config);
      const project = layers.length === 0 ? null : { layers, checks: checksFor(toml, layers, ours) };
      for (const check of project?.checks ?? []) usable(withIgnored(check, []));
      loaded.set(config, project);
      return project;
    } catch (e) { throw badConfig(root, config, e); }
  };
  const projects = new Map(files.map(({ file }) => {
    const at = configsAbove(root, file, NAMES).find((config) => load(config) !== null);
    return [file, at ? loaded.get(at) : null];
  }));
  return (file) => {
    const project = projects.get(file);
    if (!project || isExcluded(project.layers, root, file)) return null;
    const more = perFileIgnores(project.layers, root, file);
    return project.checks.map((check) => withIgnored(check, more));
  };
}

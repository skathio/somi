// quality/lint-ruff.mjs: Python, linted by the vendored Ruff, in its WebAssembly build, which is the same file on every platform and is
// handed a text, so it reads nothing from the disk. Ruff gives its rules no severity, so scripts/vendor/linters/ruff/defaults.json does:
// the rules under `error` fail a change, those under `warning` advise, and `settings` is what a ruff.toml would hold beside them.
// Where the user trusts the repository's own config, lint-ruff-project.mjs puts it over these. A rule only the project turns on advises.

import { lintEach } from './lint-files.mjs';
import { projectSettings } from './lint-ruff-project.mjs';
import { lintInThread } from './lint-thread.mjs';

const DEFAULTS = 'ruff/defaults.json';
const RUNTIME = 'ruff/ruff.cjs';
const WASM = 'ruff/ruff_wasm_bg.wasm';
const TOML = 'ruff/toml.cjs';
const SYNTAX = 'invalid-syntax';

export const RUFF = Object.freeze({
  name: 'ruff',
  title: 'Ruff',
  languages: new Set(['python']),
  run: (files, root) => lintInThread('ruff', { vendored: [DEFAULTS, RUNTIME, WASM, ...(root ? [TOML] : [])], files, root }),
});

// The runtime reads its WebAssembly from the disk with fs, so it is given an fs that holds the checked bytes and nothing else.
function maker({ load, bytes }) {
  const start = () => load(RUNTIME, { fs: () => ({ readFileSync: () => bytes(WASM) }) });
  let runtime = start();
  const made = new Map();
  return {
    /** A Ruff with these options, made once for each. */
    ruffFor(settings) {
      const key = JSON.stringify(settings);
      if (!made.has(key)) made.set(key, new runtime.Workspace(settings, runtime.PositionEncoding.Utf16));
      return made.get(key);
    },
    restart() {
      runtime = start();
      made.clear();
    },
  };
}

// Code nested past what Ruff's stack holds runs either out of the engine's stack, a RangeError, or off the end of Ruff's own.
function check(ruff, text) {
  try { return ruff.check(text); } catch (e) {
    if (e instanceof WebAssembly.RuntimeError && /out of bounds/.test(e.message)) throw new RangeError(e.message, { cause: e });
    throw e;
  }
}

// What each check finds in a text, and once what more than one of them does.
function found(ruffs, text) {
  const all = ruffs.flatMap((ruff) => check(ruff, text)).map((d) => ({ line: d.start_location.row, column: d.start_location.column, rule: d.code ?? SYNTAX, message: d.message }));
  const once = new Map(all.map((d) => [JSON.stringify(d), d]));
  return [...once.values()].sort((a, b) => a.line - b.line || a.column - b.column);
}

/** Ruff's report on `files`, in the worker thread. */
export function lintWithRuff(vendored, files, root) {
  const { error, warning, settings } = vendored.json(DEFAULTS);
  const errors = new Set(error);
  const ours = { ...settings, lint: { ...settings.lint, select: [...error, ...warning] } };
  // Code too deep for Ruff stops it mid-call, and it does not take its own stack back, so the next file gets a fresh one.
  const { ruffFor, restart } = maker(vendored);
  const project = root ? projectSettings({ toml: vendored.load(TOML), usable: ruffFor }, { files, root, ours }) : () => null;
  return lintEach(RUFF.title, files, (file, text) => {
    const reports = found((project(file) ?? [ours]).map(ruffFor), text);
    const fatal = reports.find((d) => d.rule === SYNTAX);
    return { fatal, findings: reports.filter((d) => d.rule !== SYNTAX).map(({ line, rule, message }) => ({ line, rule, message, severity: errors.has(rule) ? 'error' : 'warning' })) };
  }, restart);
}

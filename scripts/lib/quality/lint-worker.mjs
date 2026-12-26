// quality/lint-worker.mjs: the thread lint-thread.mjs starts for one linter. It runs the linter from the checked bytes it was handed and
// posts one report.

import { createRequire, isBuiltin } from 'node:module';
import vm from 'node:vm';
import { parentPort, workerData } from 'node:worker_threads';
import { lintWithEslint } from './lint-eslint.mjs';
import { lintWithRuff } from './lint-ruff.mjs';

const LINTERS = { eslint: lintWithEslint, ruff: lintWithRuff };
const { linter, vendored, files, root } = workerData;
const builtin = createRequire(import.meta.url);

const text = (name) => Buffer.from(vendored[name]).toString('utf8');

/**
 * The exports of a vendored CommonJS file. What it requires is what `modules` gives it, or a module of Node's own. Nothing else is looked
 * for, so no package on this machine is ever loaded into a linter.
 */
function load(name, modules = {}) {
  const module = { exports: {} };
  const require = (id) => {
    if (Object.hasOwn(modules, id)) return modules[id]();
    if (isBuiltin(id)) return builtin(id);
    throw Object.assign(new Error(`Cannot find module '${id}'`), { code: 'MODULE_NOT_FOUND' });
  };
  vm.compileFunction(text(name), ['exports', 'require', 'module', '__filename', '__dirname'], { filename: name })(module.exports, require, module, name, '.');
  return module.exports;
}

parentPort.postMessage(await LINTERS[linter]({ load, bytes: (name) => vendored[name], json: (name) => JSON.parse(text(name)) }, files, root));

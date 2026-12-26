// linters.mjs: the quality gate's linters and whether each can run here, as `somi linters` and /somi-config show them, and the install of the
// one that does not ship.

import { installClangTidy, startError } from './clang-tidy-install.mjs';
import { declineClangTidy } from './clang-tidy-offer.mjs';
import { clangTidyBuild, isInstalled } from './quality/clang-tidy-build.mjs';
import { firstLine } from './quality/lint-files.mjs';
import { resolveLint } from './quality/lint-settings.mjs';
import { linterFile, linterFiles } from './quality/lint-thread.mjs';
import { LINTERS } from './quality/lint.mjs';

const shown = (value) => `${JSON.stringify(value)}\n`;

/** Why a linter's shipped files cannot be used, or null: each is checked against its hash. */
function damaged(name) {
  try { for (const file of Object.keys(linterFiles(name))) linterFile(file); } catch (e) { return firstLine(e); }
  return null;
}

function origin(name, env) {
  if (name !== 'clang-tidy') return { version: Object.values(linterFiles(name)).find((f) => f.package !== 'somi').version, from: 'ships with SoMi' };
  const { version, download: pinned, folder, program } = clangTidyBuild(env);
  if (!isInstalled({ program })) return { version, from: pinned ? `downloaded by \`somi linters install\` from ${pinned.url}` : 'no build for this platform' };
  return { version, from: `installed in ${folder}, from ${pinned.url}`, broken: startError(program) };
}

/** Each linter as { name, version, from, can_run, why }, where `why` is there only when it cannot run. */
function linterStates(env = process.env) {
  return LINTERS.map((linter) => {
    const { version, from, broken } = origin(linter.name, env);
    const why = damaged(linter.name) ?? linter.unavailable?.(env) ?? broken;
    return { name: linter.name, version, from, can_run: !why, ...(why ? { why } : {}) };
  });
}

/** How linting is set in the user's and the project's config, as { enabled, project_config, linters }. */
export const lintState = (layers, env) => ({ ...resolveLint(layers).lint, linters: linterStates(env) });

/** Runs `somi linters` with `args`: the exit code, and what to write to the output and to the error output. */
export async function lintersCommand(args, usage) {
  if (args.length === 0) return { code: 0, out: shown({ linters: linterStates() }), err: '' };
  if (args.length === 1 && args[0] === 'decline') return { code: 0, out: shown(declineClangTidy()), err: '' };
  if (args.length > 1 || args[0] !== 'install') return { code: 1, out: '', err: `somi: ${usage}\n` };
  try {
    return { code: 0, out: shown(await installClangTidy()), err: '' };
  } catch (e) { return { code: 1, out: '', err: `somi: clang-tidy was not installed: ${e.message}\n` }; }
}

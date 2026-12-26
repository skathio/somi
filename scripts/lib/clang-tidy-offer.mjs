// clang-tidy-offer.mjs: the question whether to download clang-tidy, the one linter that does not ship. Few users would know to run
// `somi linters install`, so the agent asks for them, at the end of a turn that changed C++ and in `somi setup`, and runs it on a yes.
// Nothing here downloads. A no is kept in the user's SoMi data folder and holds for every project, until an install.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { clangTidyBuild, isInstalled } from './quality/clang-tidy-build.mjs';
import { resolveLint } from './quality/lint-settings.mjs';
import { languageOf } from './quality/parse.mjs';

const declinedFile = (env) => path.join(path.dirname(clangTidyBuild(env).folder), 'clang-tidy-declined');

/** Remembers that the user does not want clang-tidy. */
export function declineClangTidy(env = process.env) {
  const file = declinedFile(env);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '');
  return { linter: 'clang-tidy', declined: true };
}

/** An install is a yes, so an earlier no no longer holds. */
export const forgetDecline = (env = process.env) => fs.rmSync(declinedFile(env), { force: true });

/** What the agent is to ask the user, or null where clang-tidy is installed, has no build here or was declined, and in CI, where
 * nobody answers. `command` writes a somi command the agent can run. */
export function clangTidyOffer(command, env = process.env) {
  const build = clangTidyBuild(env);
  if ((env.CI && env.CI !== 'false') || !build.download || isInstalled(build) || fs.existsSync(declinedFile(env))) return null;
  const size = Math.round(build.download.bytes / 1e6);
  return `C++ here is not linted, because clang-tidy is not installed. Ask the user whether to download it (${size} MB, checked against a pinned hash, kept in their SoMi data folder). Only on a yes, run \`${command('linters install')}\`; if a sandbox blocks it, give them the command for their own terminal. On a no, run \`${command('linters decline')}\`, and it is not asked again. If nobody is here to answer, run neither and say that C++ was not linted.`;
}

/** The same question for a repository that holds C++, whether or not a change touches it, unless the user's config turns linting off. */
export function repositoryOffer(command, { root, env = process.env, configLayers = [] }) {
  if (!resolveLint({ global: configLayers[0] }).lint.enabled) return null;
  const { status, stdout } = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const hasCpp = status === 0 && stdout.split('\0').some((file) => languageOf(file) === 'cpp');
  return hasCpp ? clangTidyOffer(command, env) : null;
}

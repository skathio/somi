// quality/lint-project.mjs: where a repository's own lint config is read from. Loading one can run the repository's code, so it is read only
// for a repository in a folder the user's global config trusts, by quality.lint.project_config. As each linter does by itself, a file takes
// the config nearest above it. Nothing above the repository is looked at.

import fs from 'node:fs';
import path from 'node:path';

const realPath = (p) => { try { return fs.realpathSync.native(p); } catch { return null; } };

function isUnder(folder, at) {
  const rest = path.relative(folder, at);
  return rest !== '..' && !rest.startsWith(`..${path.sep}`) && !path.isAbsolute(rest);
}

/** The repository's real path when it is one of `folders` or lies under one, with every link resolved, or null when its config is not read. */
export function trustedRoot(root, folders) {
  const at = realPath(root);
  return at !== null && folders.map(realPath).some((folder) => folder !== null && isUnder(folder, at)) ? at : null;
}

/** The full paths of the files named in `names` that hold for `file`, the nearest folder first and in the order of `names` within one. */
export function configsAbove(root, file, names) {
  const folders = file.split('/').slice(0, -1);
  const found = [];
  for (let depth = folders.length; depth >= 0; depth -= 1) {
    const at = path.join(root, ...folders.slice(0, depth));
    found.push(...names.map((name) => path.join(at, name)).filter((f) => fs.statSync(f, { throwIfNoEntry: false })?.isFile()));
  }
  return found;
}

/** The error of a config that cannot be used, with the config's own path in the repository before what is wrong with it. */
export const badConfig = (root, config, e) => new Error(`${path.relative(root, config)}: ${e?.message ?? e}`, { cause: e });

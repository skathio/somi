// quality/clang-tidy-build.mjs: which clang-tidy this machine uses and where it is kept. It is too large to ship, so
// scripts/vendor/linters/clang-tidy/downloads.json pins one archive per platform and `somi linters install` stores it in the user's SoMi
// data folder. Only that copy is run: another clang-tidy on this machine would have other rules.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { linterFile } from './lint-thread.mjs';

const DOWNLOADS = 'clang-tidy/downloads.json';

// The user's SoMi data folder: %LOCALAPPDATA%\somi on Windows, else $XDG_DATA_HOME/somi (an absolute one only), else ~/.local/share/somi.
function dataFolder(env) {
  if (process.platform === 'win32') return path.join(env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'somi');
  const xdg = env.XDG_DATA_HOME;
  return path.join(xdg && path.isAbsolute(xdg) ? xdg : path.join(env.HOME || os.homedir(), '.local', 'share'), 'somi');
}

// A program built for glibc does not start on a Linux with musl, such as Alpine. Node's own build says which this is.
function platformName() {
  if (process.platform !== 'linux') return `${process.platform}-${process.arch}`;
  process.report.excludeNetwork = true; // looking up the network's names is slow, and is not asked for here
  return `linux-${process.arch}${process.report.getReport().header.glibcVersionRuntime ? '' : '-musl'}`;
}

/**
 * { platform, platforms, version, download, folder, program }: the pinned clang-tidy for this machine. `download` is its { url, sha256, bytes },
 * or null where there is no build for the platform. `program` lies in `folder` as it does in the archive, beside the files it needs.
 */
export function clangTidyBuild(env = process.env) {
  const { version, builds } = JSON.parse(linterFile(DOWNLOADS).toString('utf8'));
  const platform = platformName();
  const folder = path.join(dataFolder(env), 'linters', `clang-tidy-${version}-${platform}`);
  const download = Object.hasOwn(builds, platform) ? builds[platform] : null;
  return { platform, platforms: Object.keys(builds), version, download, folder, program: path.join(folder, 'clang_tidy', 'data', 'bin', process.platform === 'win32' ? 'clang-tidy.exe' : 'clang-tidy') };
}

export const isInstalled = ({ program }) => fs.statSync(program, { throwIfNoEntry: false })?.isFile() ?? false;
export const noBuild = ({ platform, platforms }) => `there is no clang-tidy build for ${platform}, only for ${platforms.join(', ')}`;

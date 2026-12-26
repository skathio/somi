// clang-tidy-install.mjs: `somi linters install`, which downloads clang-tidy, the one linter that does not ship. Nothing is downloaded
// without that command. The archive is held in memory until its SHA-256 is the pinned one, so other bytes are never unpacked or stored, and
// the folder gets its own name only once the program in it has started.

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { forgetDecline } from './clang-tidy-offer.mjs';
import { clangTidyBuild, isInstalled, noBuild } from './quality/clang-tidy-build.mjs';
import { firstLine } from './quality/lint-files.mjs';
import { unzip } from './unzip.mjs';

const DOWNLOAD_TIMEOUT_MS = 15 * 60 * 1000;
// The program, the headers and libraries it finds by their place beside it, and its licence.
const UNPACKED = /^(clang_tidy\/data\/bin\/clang-tidy(\.exe)?$|clang_tidy\/data\/lib\/|clang_tidy\.libs\/|[^/]+\.dist-info\/licenses\/)/;

/** Why a program does not start here, or null when it does. */
export function startError(program) {
  const r = spawnSync(program, ['--version'], { encoding: 'utf8', windowsHide: true });
  if (r.status === 0) return null;
  return firstLine(r.error ?? r.stderr) || `it ended with code ${r.status ?? r.signal}`;
}

async function download({ url, sha256, bytes }) {
  const chunks = [];
  let size = 0;
  try {
    http.setGlobalProxyFromEnv?.(); // fetch does not read HTTPS_PROXY by itself, and a sandbox may leave no other way out
    const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`the server answered ${response.status}`);
    for await (const chunk of response.body) {
      chunks.push(chunk);
      size += chunk.length;
      if (size > bytes) break;
    }
  } catch (e) { throw new Error(`the download of ${url} failed: ${firstLine(e.cause?.code ?? e)}`, { cause: e }); }
  const archive = Buffer.concat(chunks);
  const got = crypto.createHash('sha256').update(archive).digest('hex');
  if (got !== sha256) throw new Error(`the SHA-256 of what ${url} sent is ${got}, not the pinned ${sha256}, so it was not unpacked`);
  return archive;
}

function writeFiles(folder, files, program) {
  for (const { name, bytes } of files) {
    const file = path.join(folder, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes, { mode: name === program ? 0o755 : 0o644 });
  }
}

/** Removes the folders from `folder` up to `first` that are empty. `first` is the topmost one this install made, if it made any. */
function removeEmpty(folder, first) {
  if (!first) return;
  try { for (let at = folder; at.startsWith(first); at = path.dirname(at)) fs.rmdirSync(at); } catch { /* another install uses it */ }
}

function store({ folder, program }, archive) {
  const files = unzip(archive, UNPACKED);
  const parent = path.dirname(folder);
  const made = fs.mkdirSync(parent, { recursive: true });
  let staging = null;
  try {
    staging = fs.mkdtempSync(path.join(parent, '.installing-'));
    const inArchive = path.relative(folder, program);
    writeFiles(staging, files, inArchive.split(path.sep).join('/'));
    const error = startError(path.join(staging, inArchive));
    if (error) throw new Error(`it does not start on this machine: ${error}`);
    // Another install may have finished meanwhile. What is there without a program is a folder someone emptied.
    if (isInstalled({ program })) return;
    fs.rmSync(folder, { recursive: true, force: true });
    fs.renameSync(staging, folder);
  } finally {
    if (staging) fs.rmSync(staging, { recursive: true, force: true });
    removeEmpty(parent, made);
  }
}

/** Installs the pinned clang-tidy, or does nothing when it is there. It throws, with nothing left behind, when it cannot. */
export async function installClangTidy() {
  const build = clangTidyBuild();
  if (!build.download) throw new Error(noBuild(build));
  const already = isInstalled(build);
  if (!already) store(build, await download(build.download));
  forgetDecline();
  return { linter: 'clang-tidy', version: build.version, already_installed: already, program: build.program };
}

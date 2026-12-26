// quality/lint-csharp.mjs: C#, linted by the vendored Roslynator analyzers. They need a compiler, so SoMi's own runner, whose source is in
// scripts/vendor/linters/roslynator/runner/, calls them with the one in the newest .NET SDK on this machine. The runner is given texts and
// the rules of scripts/vendor/linters/roslynator/defaults.json: it builds no project and reads no file of the repository.
// Where the user trusts the repository's own config, the runner is given the texts of its .editorconfig and .globalconfig files too, and
// takes the severities they set for a file over SoMi's.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { lintEach } from './lint-files.mjs';
import { askRunner } from './lint-process.mjs';
import { configsAbove } from './lint-project.mjs';
import { linterFile } from './lint-thread.mjs';

const TITLE = 'Roslynator';
const DEFAULTS = 'roslynator/defaults.json';
const RUNNER = 'somi-roslynator.dll';
const RUNS_FROM = [RUNNER, 'somi-roslynator.runtimeconfig.json', 'Roslynator.CSharp.Analyzers.dll', 'Roslynator_Analyzers_Roslynator.CSharp.dll', 'Roslynator_Analyzers_Roslynator.Common.dll', 'Roslynator_Analyzers_Roslynator.Core.dll'];
const CONFIGS = ['.editorconfig', '.globalconfig'];
const OLDEST_SDK = 8;
const NO_SDK = `C# is not linted: no .NET SDK ${OLDEST_SDK} or later was found. Install one from https://dotnet.microsoft.com/download and check that \`dotnet\` is on your PATH`;

const byVersion = (a, b) => a.version[0] - b.version[0] || a.version[1] - b.version[1] || a.version[2] - b.version[2] || Number(b.preview) - Number(a.preview);

/** The folder of the newest .NET SDK that `dotnet` on the PATH knows of, or null when there is none the runner can use. */
function findSdk() {
  // It is not started in the repository, where Windows would look for a dotnet.exe before the PATH.
  const { status, stdout } = spawnSync('dotnet', ['--list-sdks'], { cwd: os.tmpdir(), encoding: 'utf8', windowsHide: true });
  if (status !== 0) return null;
  const lines = [...stdout.matchAll(/^(\d+)\.(\d+)\.(\d+)(-\S+)? \[(.+)\]\r?$/gm)];
  const sdks = lines.map(([, major, minor, patch, preview, dir]) => ({ version: [major, minor, patch].map(Number), preview: Boolean(preview), folder: path.join(dir, `${major}.${minor}.${patch}${preview ?? ''}`) }));
  return sdks.filter((s) => s.version[0] >= OLDEST_SDK).sort(byVersion).at(-1)?.folder ?? null;
}

function start(folder, request) {
  // --roll-forward: the SDK's compiler needs the runtime that came with it, the newest, whatever the user's own setting is. The runtime's
  // debugging sockets are off, as nothing here is debugged and a crash would leave them behind.
  return askRunner('dotnet', ['exec', '--roll-forward', 'LatestMajor', path.join(folder, RUNNER)], { cwd: folder, env: { ...process.env, DOTNET_EnableDiagnostics: '0', DOTNET_ROLL_FORWARD_TO_PRERELEASE: '1' }, request });
}

function reportsIn(stdout) {
  try { return new Map(JSON.parse(stdout).files.map((f) => [f.file, f])); } catch (e) { throw new Error('it printed no report that can be read', { cause: e }); }
}

// What the runner is told of the project's configs: each file's full path with the configs that hold for it, and the text of each config.
function withConfigs(files, root) {
  const placed = files.map(({ file, text }) => ({ file, text, path: root ? path.join(root, file) : '', configs: root ? configsAbove(root, file, CONFIGS) : [] }));
  const used = new Set(placed.flatMap((f) => f.configs));
  return { files: placed, configs: Object.fromEntries([...used].map((f) => [f, fs.readFileSync(f, 'utf8')])) };
}

// .NET loads a program from the disk, so the bytes that were checked are written to a folder of this run's own and run from there.
async function lintCsharp(files, root) {
  const { error, warning } = JSON.parse(linterFile(DEFAULTS).toString('utf8'));
  const checked = RUNS_FROM.map((name) => [name, linterFile(`roslynator/${name}`)]);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'somi-roslynator-'));
  try {
    for (const [name, bytes] of checked) fs.writeFileSync(path.join(folder, name), bytes);
    const reports = reportsIn(await start(folder, { sdk: findSdk(), folder, error, warning, ...withConfigs(files, root) }));
    return lintEach(TITLE, files, (file) => {
      if (!reports.has(file)) throw new Error('it gave no report');
      return reports.get(file);
    });
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
}

export const ROSLYNATOR = Object.freeze({
  name: 'roslynator',
  title: TITLE,
  languages: new Set(['c-sharp']),
  /** Why it cannot run on this machine and what to do about it, or null when it can. */
  unavailable: () => (findSdk() ? null : NO_SDK),
  run: lintCsharp,
});

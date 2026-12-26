// What the tests of the linters themselves share: the files SoMi ships and their hash manifest, a copy of the plugin to change one in, the
// real clang-tidy when a run asks for it, and a PATH without the tools this machine has. The manifest has the shape of the parser's, in
// scripts/vendor/tree-sitter/manifest.json: { files: { <path in the folder>: { version, license, sha256, ... } } }.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { REPO } from './helpers.mjs';
import { homeEnv, lintFindings, lintRepo, runCli, tempDir } from './lint-harness.mjs';

export const VENDORED = path.join('scripts', 'vendor', 'linters');
export const vendoredManifest = (plugin = REPO) => JSON.parse(fs.readFileSync(path.join(plugin, VENDORED, 'manifest.json'), 'utf8')).files;
const SOURCE_OR_LICENCE = /licen[sc]e|notice|\.(cs|csproj|md|txt)$/i;
/** The files a linter runs from, by the manifest: what matches its name and is neither a licence nor source. */
export const runFiles = (named, plugin = REPO) => Object.keys(vendoredManifest(plugin)).filter((f) => named.test(f) && !SOURCE_OR_LICENCE.test(f));

/** A copy of the plugin, so a shipped file can be changed. */
export function pluginCopy(t) {
  const copy = tempDir(t, 'somi-plugin-');
  for (const part of ['scripts', 'rules', 'library', 'workflows', 'profiles', 'agents', 'package.json', 'VERSION']) fs.cpSync(path.join(REPO, part), path.join(copy, part), { recursive: true });
  return copy;
}

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
// How a linter is broken: a script for Node and one for the shell. Loaded by the gate itself rather than started by it, each throws.
const IN_GATE = "if (/somi\\.mjs$/.test(process.argv[1] ?? '')) throw new Error('planted crash\\nsecond line');\n";
const BREAKS = {
  crash: [`${IN_GATE}process.stderr.write('planted crash\\nsecond line\\n');\nprocess.exit(3);\n`, "#!/bin/sh\necho 'planted crash' >&2\necho 'second line' >&2\nexit 3\n"],
  garbage: [`${IN_GATE}process.stdout.write('not a report');\nprocess.exit(0);\n`, "#!/bin/sh\necho 'not a report'\nexit 0\n"],
  hang: [`${IN_GATE}Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60000);\n`, '#!/bin/sh\nexec sleep 60\n'],
};

/** Replaces the files one linter runs from with ones that crash, print what is no report or never end, and writes their hashes to the manifest, so they pass the check and run. */
export function breakLinter(plugin, named, how = 'crash') {
  const [script, shell] = BREAKS[how];
  const file = path.join(plugin, VENDORED, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const name of runFiles(named, plugin).filter((f) => !/\.(wasm|json|ya?ml|toml)$/.test(f))) {
    const target = path.join(plugin, VENDORED, name);
    const text = /\.[cm]?js$/.test(name) ? script : shell;
    fs.writeFileSync(target, text);
    fs.chmodSync(target, 0o755);
    Object.assign(manifest.files[name], { sha256: sha256(text), bytes: Buffer.byteLength(text) });
  }
  fs.writeFileSync(file, JSON.stringify(manifest));
}

/** Each file the manifest lists has the hash it says, and a file changed by one byte is refused rather than run. */
export function assertRefusesTampering(t, { named, files }) {
  const names = runFiles(named);
  assert.ok(names.length > 0, `the manifest lists files for ${named}`);
  for (const name of names) assert.equal(sha256(fs.readFileSync(path.join(REPO, VENDORED, name))), vendoredManifest()[name].sha256, name);
  const plugin = pluginCopy(t);
  const r = lintRepo(t);
  r.write(files);
  assert.equal(r.quality('commit', { plugin }).status, 0, 'the copy works, and the code is clean');
  for (const name of names) fs.appendFileSync(path.join(plugin, VENDORED, name), '\n');
  const after = runCli(r.dir, ['quality', '--scope', 'commit'], { plugin, env: homeEnv(r.home) });
  assert.notEqual(after.status, 0, 'a change is not passed by a linter that was refused');
  assert.deepEqual(after.json ? lintFindings(after.json) : [], []);
}

// ------------------------------------------------------------------------------------------------- the tools

let installed = null;
const PROXIES = ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy'];
/** The home folder clang-tidy is installed in, and the install's own result. */
export function clangTidyHome() {
  if (installed) return installed;
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'somi-clang-tidy-')));
  process.on('exit', () => fs.rmSync(home, { recursive: true, force: true }));
  const own = Object.fromEntries(PROXIES.map((k) => [k, process.env[k] ?? '']));
  const result = runCli(home, ['linters', 'install'], { env: { ...homeEnv(home), ...own } });
  installed = { home, result, env: homeEnv(home) };
  return installed;
}
export function clangTidyEnv() {
  const { result, env } = clangTidyHome();
  assert.equal(result.status, 0, `clang-tidy is installed: ${result.stdout}${result.stderr}`);
  return env;
}

/** A PATH with git and what `tools` maps to a script, and nothing else, so a tool this machine has is not found. */
export function onlyPath(t, tools = {}) {
  const bin = tempDir(t, 'somi-bin-');
  const real = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  fs.symlinkSync(real, path.join(bin, 'git'));
  fs.symlinkSync('/bin/sh', path.join(bin, 'sh'));
  for (const [name, text] of Object.entries(tools)) fs.writeFileSync(path.join(bin, name), text, { mode: 0o755 });
  return { PATH: bin, DOTNET_ROOT: undefined, DOTNET_HOST_PATH: undefined };
}

/** Every object in a value that names a linter in one of its own fields: how a linter's state is shown, whatever holds it. */
export function entries(value, name) {
  if (value === null || typeof value !== 'object') return [];
  const own = !Array.isArray(value) && Object.values(value).some((v) => typeof v === 'string' && v.toLowerCase() === name);
  return [...(own ? [value] : []), ...Object.values(value).flatMap((v) => entries(v, name))];
}
/** Whether a linter is shown as one that can run here. */
export function canRun(value, name) {
  const flags = Object.values(entries(value, name)[0] ?? {}).filter((v) => typeof v === 'boolean');
  return flags.length > 0 && flags.every(Boolean);
}

/** Every path under a folder, for what a command left behind. */
export const treeOf = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map(String).sort() : []);

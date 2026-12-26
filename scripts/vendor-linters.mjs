#!/usr/bin/env node
// scripts/vendor-linters.mjs: builds the ESLint, Ruff and Roslynator that ship in scripts/vendor/linters/, for whoever updates them. SoMi itself never
// runs it. It installs the versions pinned by integrity in scripts/vendor/linters/source/ into a temporary folder, with no install
// scripts, bundles ESLint with typescript-eslint into one file, Ruff's own runtime into another and a TOML parser into a third, copies TypeScript and Ruff's WebAssembly
// unchanged, and writes the licence texts and each file's SHA-256. For C# it builds SoMi's runner from its source in roslynator/runner/ and
// copies the analyzers from the NuGet package its own lockfile pins, which needs a .NET SDK. Their package holds no licence file, so
// roslynator/LICENSES.txt is kept by hand. The same lockfiles, and for the runner the same SDK, give the same bytes, so a second run shows
// whether what ships is what it built. clang-tidy does not ship: clang-tidy/downloads.json, kept by hand, pins what a user downloads.
//   node scripts/vendor-linters.mjs
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'vendor', 'linters');
const TYPESCRIPT = 'node_modules/typescript';
const RUFF = 'node_modules/@astral-sh/ruff-wasm-nodejs';
// Ruff's WebAssembly takes its options as an object, so a project's ruff.toml needs a parser of its own.
const TOML = 'node_modules/smol-toml';
const COPIES = [
  [TYPESCRIPT, 'lib/typescript.js', 'eslint/typescript.js'],
  [RUFF, 'ruff_wasm_bg.wasm', 'ruff/ruff_wasm_bg.wasm'],
];
const ROSLYNATOR = 'roslynator.analyzers';
const RUNNER = ['somi-roslynator.dll', 'somi-roslynator.runtimeconfig.json'];
// The analyzers for SDK 8's compiler and later ones, without the code fixes, which only an editor runs.
const ANALYZERS = ['Roslynator.CSharp.Analyzers.dll', ...['CSharp', 'Common', 'Core'].map((part) => `Roslynator_Analyzers_Roslynator.${part}.dll`)];
const LICENCE = /^(licen[sc]e|copying|notice|thirdpartynotice)/i;

// What the bundle gives the gate. typescript-eslint loads TypeScript, which is slow, so it waits until a TypeScript file asks for it.
const ENTRY = `
exports.Linter = require('eslint/universal').Linter;
exports.SourceCode = require('./node_modules/eslint/lib/languages/js/source-code').SourceCode;
exports.FlatConfigArray = require('./node_modules/eslint/lib/config/flat-config-array').FlatConfigArray;
exports.typescript = () => ({ parser: require('@typescript-eslint/parser'), plugin: require('@typescript-eslint/eslint-plugin') });
`;
// typescript-eslint asks for the whole of ESLint, whose other half finds and loads config files and plugins from the disk. The gate has no
// use for that half and must not run it, so the bundle holds only the part that lints a text.
const ESLINT_API = `
class NotShipped {}
exports.Linter = require('eslint/universal').Linter;
exports.SourceCode = require('./node_modules/eslint/lib/languages/js/source-code').SourceCode;
exports.ESLint = NotShipped;
exports.RuleTester = NotShipped;
exports.builtinRules = require('./node_modules/eslint/lib/rules');
`;

// What the manifest says of a file that is SoMi's own.
const OWN = { package: 'somi', version: '1', license: 'MIT' };
const BUNDLE = { bundle: true, metafile: true, platform: 'node', format: 'cjs', target: 'node20', legalComments: 'inline' };

const eslintApi = (dir) => ({
  name: 'eslint-api',
  setup(build) {
    build.onResolve({ filter: /^eslint(\/use-at-your-own-risk)?$/ }, () => ({ path: 'eslint', namespace: 'api' }));
    build.onLoad({ filter: /.*/, namespace: 'api' }, () => ({ contents: ESLINT_API, resolveDir: dir, loader: 'js' }));
  },
});

/** Bundles ESLint, Ruff's runtime and the TOML parser, and returns the folder of each package that went into ESLint's, as the lockfile names them. */
async function bundle(dir) {
  const { build } = createRequire(path.join(dir, 'package.json'))('esbuild');
  const { metafile } = await build({
    ...BUNDLE, absWorkingDir: dir, outfile: path.join(DIR, 'eslint', 'eslint.cjs'), external: ['typescript'], plugins: [eslintApi(dir)],
    stdin: { contents: ENTRY, resolveDir: dir, sourcefile: 'entry.cjs' },
  });
  await build({ ...BUNDLE, absWorkingDir: dir, outfile: path.join(DIR, 'ruff', 'ruff.cjs'), entryPoints: [`${RUFF}/ruff_wasm.js`] });
  await build({ ...BUNDLE, absWorkingDir: dir, outfile: path.join(DIR, 'ruff', 'toml.cjs'), entryPoints: ['smol-toml'] });
  const folders = Object.keys(metafile.inputs).map((f) => /^(?:.*\/)?node_modules\/(?:@[^/]+\/)?[^/]+(?=\/)/.exec(f)?.[0]);
  return [...new Set(folders.filter(Boolean))].sort();
}

function packageFacts(dir, lock, folder) {
  const { name, license } = JSON.parse(fs.readFileSync(path.join(dir, folder, 'package.json'), 'utf8'));
  const { version, integrity } = lock.packages[folder];
  return { package: name, version, license, tarball_integrity: integrity };
}

// A package's licence files, or its README's licence section when it has none, as natural-compare's is.
function licenceOf(folder) {
  const read = (f) => fs.readFileSync(path.join(folder, f), 'utf8').replaceAll('\r\n', '\n').trim();
  const files = fs.readdirSync(folder).filter((f) => LICENCE.test(f)).sort();
  if (files.length > 0) return files.map(read).join('\n\n');
  const section = /^#* *licen[sc]e *$[\s\S]*/im.exec(read('README.md'))?.[0];
  if (!section) throw new Error(`${folder} has no licence text`);
  return section;
}

const licenceTexts = (dir, lock, folders) => folders.map((folder) => {
  const { package: name, version, license } = packageFacts(dir, lock, folder);
  return `${name} ${version} (${license})\n\n${licenceOf(path.join(dir, folder))}\n`;
}).join(`\n${'-'.repeat(80)}\n\n`);

function hashed(name, facts) {
  const bytes = fs.readFileSync(path.join(DIR, name));
  return [name, { ...facts, bytes: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex') }];
}

/** Builds the C# runner, with every package in a folder of this run's own, and copies the analyzers beside it. */
function vendorRoslynator(dir) {
  const source = path.join(dir, 'runner');
  const packages = path.join(dir, 'packages');
  const to = path.join(DIR, 'roslynator');
  fs.cpSync(path.join(to, 'runner'), source, { recursive: true });
  const dotnet = (...args) => execFileSync('dotnet', args, { cwd: source, stdio: 'inherit', env: { ...process.env, NUGET_PACKAGES: packages } });
  dotnet('restore', '--locked-mode');
  dotnet('build', '--no-restore', '--configuration', 'Release', '--output', 'out');
  const { resolved: version, contentHash } = JSON.parse(fs.readFileSync(path.join(source, 'packages.lock.json'), 'utf8')).dependencies['net8.0']['Roslynator.Analyzers'];
  for (const name of RUNNER) fs.copyFileSync(path.join(source, 'out', name), path.join(to, name));
  // Written rather than copied, since NuGet unpacks its files as executable.
  for (const name of ANALYZERS) fs.writeFileSync(path.join(to, name), fs.readFileSync(path.join(packages, ROSLYNATOR, version, 'analyzers', 'dotnet', 'roslyn4.7', 'cs', name)));
  return [
    ...RUNNER.map((name) => hashed(`roslynator/${name}`, OWN)),
    ...ANALYZERS.map((name) => hashed(`roslynator/${name}`, { package: 'Roslynator.Analyzers', version, license: 'Apache-2.0', nuget_content_hash: contentHash })),
  ];
}

async function vendor(dir) {
  for (const f of ['package.json', 'package-lock.json']) fs.copyFileSync(path.join(DIR, 'source', f), path.join(dir, f));
  execFileSync('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: dir, stdio: 'inherit', shell: process.platform === 'win32' });
  const lock = JSON.parse(fs.readFileSync(path.join(dir, 'package-lock.json'), 'utf8'));
  const bundled = await bundle(dir);
  const packages = bundled.map((folder) => packageFacts(dir, lock, folder));
  for (const [folder, from, to] of COPIES) fs.copyFileSync(path.join(dir, folder, from), path.join(DIR, to));
  fs.writeFileSync(path.join(DIR, 'eslint', 'LICENSES.txt'), licenceTexts(dir, lock, [...bundled, TYPESCRIPT]));
  fs.writeFileSync(path.join(DIR, 'ruff', 'LICENSES.txt'), licenceTexts(dir, lock, [RUFF, TOML]));
  const { version } = packages.find((p) => p.package === 'eslint');
  const license = [...new Set(packages.map((p) => p.license))].sort().join(' AND ');
  return [
    hashed('eslint/eslint.cjs', { package: 'eslint', version, license, bundled: packages }),
    hashed('ruff/ruff.cjs', packageFacts(dir, lock, RUFF)),
    hashed('ruff/toml.cjs', packageFacts(dir, lock, TOML)),
    ...COPIES.map(([folder, , to]) => hashed(to, packageFacts(dir, lock, folder))),
    ...vendorRoslynator(dir),
    ...['eslint', 'ruff', 'roslynator', 'clang-tidy'].map((linter) => hashed(`${linter}/defaults.json`, OWN)),
    hashed('clang-tidy/downloads.json', OWN),
  ];
}

const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'somi-vendor-linters-'));
try {
  const file = path.join(DIR, 'manifest.json');
  const files = await vendor(temporary);
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, `${JSON.stringify({ ...manifest, files: { ...manifest.files, ...Object.fromEntries(files) } }, null, 2)}\n`);
} finally { fs.rmSync(temporary, { recursive: true, force: true }); }

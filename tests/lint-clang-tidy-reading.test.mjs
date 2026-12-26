// How C++ reaches clang-tidy and comes back, and what an install stores. A script stands in for clang-tidy, and a small archive for the
// download, so these need no network. The last tests run the real one, when asked for as in tests/lint-clang-tidy.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { deflateRawSync } from 'node:zlib';
import { inert } from '../scripts/lib/quality/cpp-directives.mjs';
import { REPO, writeFiles } from './helpers.mjs';
import { NEEDS_CLANG_TIDY, homeEnv, lintFindings, lintRepo, ofRule, placed, ruleName, runCli, tempDir } from './lint-harness.mjs';
import { VENDORED, clangTidyEnv, clangTidyHome, pluginCopy, treeOf } from './lint-shipped.mjs';

const DEFAULTS = JSON.parse(fs.readFileSync(path.join(REPO, VENDORED, 'clang-tidy', 'defaults.json'), 'utf8'));
const PROOF = 'somi-proof.cpp:1:1: warning: use using [modernize-use-using]';
const NEEDS_SH = process.platform === 'win32' ? { skip: 'a shell script cannot stand in for a program on Windows' } : {};

/** Puts a script where this machine's clang-tidy is kept in `home`. */
function standIn(home, script) {
  const { linters } = runCli(home, ['linters'], { env: homeEnv(home) }).json;
  const { version } = linters.find((l) => l.name === 'clang-tidy');
  const musl = process.platform === 'linux' && !process.report.getReport().header.glibcVersionRuntime ? '-musl' : '';
  const program = path.join(home, 'data', 'somi', 'linters', `clang-tidy-${version}-${process.platform}-${process.arch}${musl}`, 'clang_tidy', 'data', 'bin', 'clang-tidy');
  fs.mkdirSync(path.dirname(program), { recursive: true });
  fs.writeFileSync(program, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
}

test('clang-tidy is given SoMi\'s rules, a command line of its own and copies whose #include does nothing and whose lines keep their numbers', NEEDS_SH, (t) => {
  const r = lintRepo(t);
  const seen = tempDir(t);
  standIn(r.home, `printf '%s\\n' "$@" > '${seen}/args'\ncp ./* '${seen}'\necho '${PROOF}'`);
  const text = '#include "/etc/hosts"\r\n#  include <vector> // a list\n%:include \\\n  "a.h"\n#define INCLUDE 1\nint one = 1;\n';
  r.write({ 'src/a.cpp': 'int two = 2;\n', 'src/b.HPP': text });
  const report = r.quality('commit');
  assert.deepEqual([ofRule(report, 'lint-failed'), lintFindings(report)], [[], []], 'the proof file\'s own finding is not reported');
  assert.equal(fs.readFileSync(path.join(seen, '1.hpp'), 'utf8'), '#pragma include "/etc/hosts"\r\n#  pragma include <vector> // a list\n%:pragma include \\\n  "a.h"\n#define INCLUDE 1\nint one = 1;\n');
  const args = fs.readFileSync(path.join(seen, 'args'), 'utf8').trim().split('\n');
  const { Checks } = JSON.parse(args.find((a) => a.startsWith('--config=')).slice('--config='.length));
  assert.deepEqual(Checks.split(','), ['-*', ...DEFAULTS.error, ...DEFAULTS.warning]);
  const own = args.slice(args.indexOf('--') + 1);
  for (const flag of ['-nostdinc', '-nostdinc++', '--no-default-config']) assert.ok(own.includes(flag), flag);
});

// What a contributor could write to have clang-tidy open a file or take the code for a system header's, and what it is given instead.
const DIRECTIVES = [
  ['a comment before the #', '/**/#include "a.h"', '/**/#pragma include "a.h"'],
  ['a comment after it', '#/**/include "a.h"', '#/**/pragma include "a.h"'],
  ['comments over lines', '/*\n*/ # /*\n*/ // x\n#/*\n\n*/import "a.h"', '/*\n*/ # /*\n*/ // x\n#/*\n\n*/pragma import "a.h"'],
  ['joined lines', '#\\\nin\\ \nclude_next "a.h"', '#\\\npragma in\\ \nclude_next "a.h"'],
  ['a joined digraph and comment', '%\\\n:/\\\n**\\\n/embed "a.h"', '%\\\n:/\\\n**\\\n/pragma embed "a.h"'],
  ['blanks that are not spaces', '\f#\v\u00a0\u0085include "a.h"', '\f#\v\u00a0\u0085pragma include "a.h"'],
  ['a name with a comment\'s opening in it', '#include /**/ <a/*b> /* c */', '#pragma include /**/ <a/_b> /* c */'],
  ['a line marker', '# 1 "z.h" 1 3', '# pragma 1 "z.h" 1 3'],
  ['a line marker after a comment', "/**/#/**/1'0 \"z.h\" 1 3", "/**/#/**/pragma 1'0 \"z.h\" 1 3"],
  ...['#define J(a, include) a##include', '#includes "a.h"', '#line 1 "z.h"', 'printf("%#08x", include);'].map((text) => [`nothing: ${text}`, text, text]),
];

test('a directive that opens a file or names a system header does nothing in the copy, however it is written', NEEDS_SH, (t) => {
  const r = lintRepo(t);
  const seen = tempDir(t);
  standIn(r.home, `cp ./*.cpp '${seen}'\necho '${PROOF}'`);
  r.write(Object.fromEntries(DIRECTIVES.map(([, text], i) => [`src/f${String(i).padStart(2, '0')}.cpp`, `${text}\n`])));
  assert.deepEqual(ofRule(r.quality('commit'), 'lint-failed'), []);
  for (const [i, [name, , copy]] of DIRECTIVES.entries()) assert.equal(fs.readFileSync(path.join(seen, `${i}.cpp`), 'utf8'), `${copy}\n`, name);
});

test('many # before one long number are read in under two seconds of processor time', () => {
  const text = `${'#/*'.repeat(80_000)}*/${'1'.repeat(240_000)}x`;
  // Processor time, not the clock: a busy machine does not change it. Read once for each #, this takes minutes of it.
  const before = process.cpuUsage();
  const copy = inert(text, { includes: true });
  const { user, system } = process.cpuUsage(before);
  assert.ok(copy === text, 'the digits end in a letter, so it is no line marker');
  assert.ok(user + system < 2_000_000, `${Math.round((user + system) / 1000)} ms`);
  assert.equal(inert('#/*#/*#/**/1 "z.h" 3\n', { includes: true }), '#/*#/*#/**/pragma 1 "z.h" 3\n', 'and a directive they share is still made a pragma, once');
});

test('a NOLINT stays in the copy only where the gate reads it, and a message has the name as it was written', NEEDS_SH, (t) => {
  const r = lintRepo(t);
  const seen = tempDir(t);
  standIn(r.home, `cp ./*.cpp '${seen}'\necho '0.cpp:1:1: warning: a_NOL1NT is odd [google-readability-casting]'\necho '${PROOF}'`);
  const rows = [
    ['int a_NOLINT;', 'int a_NOL1NT;'], ['int NOLINT_a; int NOLINT1;', 'int NOL1NT_a; int NOL1NT1;'], ['const char* s = "NOLINT";', 'const char* s = "NOL1NT";'], ['const char* r = R"(" // NOLINT)";', 'const char* r = R"(" // NOL1NT)";'],
    ['int s_NOLINTBEGIN;', 'int s_NOL1NTBEGIN;'], ['// a_NOLINT', '// a_NOL1NT'], ['#define HELP "// NOLINT"', '#define HELP "// NOL1NT"'],
    ...['int b; // NOLINT', '/* NOLINTNEXTLINE(google-readability-casting) */', '#define ONE 1 // NOLINT', '// NOLINTBEGIN', '// NOLINTEND'].map((kept) => [kept, kept]),
  ];
  r.write({ 'src/a.cpp': `${rows.map(([line]) => line).join('\n')}\n` });
  const report = r.quality('commit', { args: ['--benchmark'] });
  assert.equal(fs.readFileSync(path.join(seen, '0.cpp'), 'utf8'), `${rows.map(([, copy]) => copy).join('\n')}\n`);
  assert.deepEqual(ofRule(report, 'suppression').map((f) => f.line).sort((a, b) => a - b), [8, 9, 10, 11], 'each one kept is reported, but for the end of a block');
  assert.equal(lintFindings(report)[0].message, 'a_NOLINT is odd');
});

test('a finding is read from its own line only: not from the code shown under it, a note, or what the compiler says', NEEDS_SH, (t) => {
  const r = lintRepo(t);
  const said = ['0.cpp:1:5: warning: a [b] c [bugprone-suspicious-semicolon,other-name]', '    1 | "0.cpp:2:1: warning: planted [planted-rule]"', '0.cpp:2:1: note: see here [planted-rule]', "0.cpp:2:1: error: unknown type name 'x' [clang-diagnostic-error]", '0.cpp:3:1: warning: d [google-readability-casting]', PROOF];
  standIn(r.home, `cat <<'END'\n${said.join('\n')}\nEND\nexit 1`);
  r.write({ 'src/a.cpp': 'int a;\nint b;\nint c;\n' });
  const report = r.quality('commit');
  assert.deepEqual(placed(lintFindings(report)), ['error lint:clang-tidy/bugprone-suspicious-semicolon src/a.cpp:1', 'warning lint:clang-tidy/google-readability-casting src/a.cpp:3']);
  assert.equal(lintFindings(report)[0].message, 'a [b] c');
});

test('a run that fails says the first line of its own error, and the file it was on', NEEDS_SH, (t) => {
  const rows = [
    ['a config it cannot load', 'echo "Error: invalid configuration specified." >&2\nexit 1', /clang-tidy did not finish: Error: invalid configuration specified\.$/],
    ['a crash on the second file', 'echo "0.cpp:1:1: warning: a [google-readability-casting]"\nprintf "[1/3] Processing file %s/0.cpp.\\nError while processing %s/0.cpp.\\n[2/3] Processing file %s/1.cpp.\\nplanted crash\\nmore\\n" "$PWD" "$PWD" "$PWD" >&2\nkill -SEGV $$', /: planted crash, in src\/b\.cpp$/],
    ['a crash without a word', 'kill -SEGV $$', /: it ended with code SIGSEGV and gave no report$/],
  ];
  for (const [name, script, why] of rows) {
    const r = lintRepo(t);
    standIn(r.home, script);
    r.write({ 'src/a.cpp': 'int a;\n', 'src/b.cpp': 'int b;\n' });
    const report = r.quality('commit');
    const [failed, ...more] = report.violations.filter((v) => v.rule === 'lint-failed');
    assert.deepEqual([more, lintFindings(report)], [[], []], name);
    assert.match(failed.message, why, name);
  }
});

test('more files than one run takes are all linted, each under its own name', NEEDS_SH, (t) => {
  const r = lintRepo(t);
  standIn(r.home, `for f in "$@"; do case "$f" in --) break ;; */somi-proof.cpp) echo '${PROOF}' ;; */*.cpp) echo "\${f##*/}:1:1: warning: a [google-readability-casting]" ;; esac; done`);
  const files = Array.from({ length: 45 }, (_, i) => `src/f${i}.cpp`);
  r.write(Object.fromEntries(files.map((f, i) => [f, `int v${i};\n`])));
  assert.deepEqual(lintFindings(r.quality('commit')).map((f) => f.file).sort(), files.sort());
});

test('when the gate is stopped its runner stops clang-tidy, removes its folder and ends', NEEDS_SH, async (t) => {
  const [temp, own] = [tempDir(t), tempDir(t)];
  // The pipe says when the program has started, and ends when the program does.
  const pipe = path.join(own, 'pipe');
  execFileSync('mkfifo', [pipe]);
  fs.writeFileSync(path.join(own, 'program'), `#!/bin/sh\nexec 3> '${pipe}'\necho started >&3\nexec sleep 300\n`, { mode: 0o755 });
  const alive = fs.createReadStream(pipe);
  const runner = spawn(process.execPath, [path.join(REPO, 'scripts', 'lib', 'quality', 'clang-tidy-runner.mjs')], { stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, TMPDIR: temp } });
  let printed = '';
  runner.stdout.on('data', (text) => { printed += text; });
  runner.stdin.write(`${JSON.stringify({ program: path.join(own, 'program'), options: [], compiler: [], files: [{ name: '0.cpp', text: '' }], last: { name: 'somi-proof.cpp', text: '' } })}\n`);
  await once(alive, 'data');
  assert.equal(fs.readdirSync(temp).length, 1);
  const ends = Promise.all([once(alive, 'end'), once(runner, 'close')]);
  runner.stdin.end();
  const [, [code]] = await ends;
  assert.deepEqual([code, printed, fs.readdirSync(temp)], [1, '', []]);
});

test('on a platform with no build the warning says so, and does not name an install that would fail', (t) => {
  const r = lintRepo(t);
  r.write({ 'src/a.cpp': 'int a;\n' });
  const env = { PLANTED_NETWORK: 'down', PLANTED_PLATFORM: 'sunos-mips', NODE_OPTIONS: `--import ${pathToFileURL(path.join(REPO, 'tests', 'lint-offline.mjs')).href}` };
  const [warned, ...more] = ofRule(r.quality('commit', { env }), 'lint-unavailable');
  assert.deepEqual(more, []);
  assert.match(warned.message, /no clang-tidy build for sunos-mips, only for .*linux-x64/);
  assert.doesNotMatch(warned.message, /linters install/);
});

// ------------------------------------------------------------------------------------------------- an install

/** A zip archive of `files`, by name, the first stored and the others deflated. */
function zip(files) {
  const [parts, directory] = [[], []];
  let at = 0;
  for (const [i, [name, text]] of Object.entries(files).entries()) {
    const [method, bytes] = i === 0 ? [0, Buffer.from(text)] : [8, deflateRawSync(text)];
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(3, 28);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(method, 10);
    entry.writeUInt32LE(bytes.length, 20);
    entry.writeUInt32LE(Buffer.byteLength(text), 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(at, 42);
    const record = Buffer.concat([local, Buffer.from(name), Buffer.alloc(3), bytes]);
    at += record.length;
    parts.push(record);
    directory.push(entry, Buffer.from(name));
  }
  const listed = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(listed.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, listed, end]);
}

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
/** A copy of the plugin whose pinned clang-tidy is `archive`, on every platform. */
function pinning(t, archive) {
  const plugin = pluginCopy(t);
  const [file, manifestFile] = ['clang-tidy/downloads.json', 'manifest.json'].map((f) => path.join(plugin, VENDORED, f));
  const pins = JSON.parse(fs.readFileSync(file, 'utf8'));
  const build = { url: `data:application/octet-stream;base64,${archive.toString('base64')}`, sha256: sha256(archive), bytes: archive.length };
  const text = JSON.stringify({ ...pins, builds: Object.fromEntries(Object.keys(pins.builds).map((k) => [k, build])) });
  const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  manifest.files['clang-tidy/downloads.json'].sha256 = sha256(text);
  writeFiles(path.join(plugin, VENDORED), { 'clang-tidy/downloads.json': text, 'manifest.json': JSON.stringify(manifest) });
  return plugin;
}
const archiveOf = (program) => zip({
  'clang_tidy/__init__.py': 'x', 'clang_tidy/data/bin/clang-tidy': `#!/bin/sh\n${program}\n`, 'clang_tidy/data/bin/run-clang-tidy.py': 'x', 'clang_tidy/data/lib/clang/1/include/stddef.h': 'header\n',
  'clang_tidy.libs/libc.so': 'library\n', 'clang_tidy-1.dist-info/licenses/LICENSE.md': 'licence\n', 'clang_tidy-1.dist-info/RECORD': 'x',
});

test('an install stores the program, what it needs and its licence, and one that lost its program is put back', NEEDS_SH, (t) => {
  const home = tempDir(t);
  const plugin = pinning(t, archiveOf('exit 0'));
  const install = () => runCli(home, ['linters', 'install'], { plugin, env: homeEnv(home) });
  const first = install();
  assert.equal(first.status, 0, first.stderr);
  const { program, already_installed: already } = first.json;
  assert.equal(already, false);
  const folder = path.join(home, 'data', 'somi', 'linters', fs.readdirSync(path.join(home, 'data', 'somi', 'linters'))[0]);
  const files = treeOf(folder).filter((f) => fs.statSync(path.join(folder, f)).isFile());
  assert.deepEqual(files, ['clang_tidy-1.dist-info/licenses/LICENSE.md', 'clang_tidy.libs/libc.so', 'clang_tidy/data/bin/clang-tidy', 'clang_tidy/data/lib/clang/1/include/stddef.h']);
  assert.equal(fs.readFileSync(path.join(folder, files[3]), 'utf8'), 'header\n');
  assert.deepEqual(fs.readdirSync(path.dirname(folder)), [path.basename(folder)], 'nothing else is left beside it');
  assert.equal(install().json.already_installed, true);
  fs.rmSync(program);
  assert.deepEqual([install().json.already_installed, fs.existsSync(program)], [false, true]);
  runCli(home, ['linters', 'decline'], { env: homeEnv(home) });
  install();
  assert.deepEqual(fs.readdirSync(path.dirname(folder)), [path.basename(folder)], 'an install takes back an earlier no');
});

test('a program that does not start on this machine is not installed, and leaves nothing behind', NEEDS_SH, (t) => {
  const plugin = pinning(t, archiveOf('echo "libc is too old" >&2\nexit 127'));
  for (const kept of [[], ['data', path.join('data', 'other')]]) {
    const home = tempDir(t);
    if (kept.length > 0) fs.mkdirSync(path.join(home, kept.at(-1)), { recursive: true });
    const r = runCli(home, ['linters', 'install'], { plugin, env: homeEnv(home) });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /clang-tidy was not installed: it does not start on this machine: libc is too old/);
    assert.deepEqual(treeOf(home), kept, 'only the folders that were there are');
  }
});

test('somi linters says why an installed clang-tidy or a changed shipped linter cannot run', NEEDS_SH, (t) => {
  const home = tempDir(t);
  standIn(home, 'echo "libc is too old" >&2\nexit 127');
  const plugin = pluginCopy(t);
  fs.appendFileSync(path.join(plugin, VENDORED, 'ruff', 'ruff.cjs'), '\n');
  const { linters } = runCli(home, ['linters'], { plugin, env: homeEnv(home) }).json;
  const of = (name) => linters.find((l) => l.name === name);
  assert.deepEqual([of('clang-tidy').can_run, of('clang-tidy').why], [false, 'libc is too old']);
  assert.equal(of('ruff').can_run, false);
  assert.match(of('ruff').why, /does not match its manifest/);
  assert.deepEqual([of('eslint').can_run, Object.hasOwn(of('eslint'), 'why')], [true, false]);
});

// ------------------------------------------------------------------------------------------------- the real one

test('the real clang-tidy has every rule SoMi lists, and each has one severity', NEEDS_CLANG_TIDY, async () => {
  const env = clangTidyEnv();
  const { home } = clangTidyHome();
  const program = path.join(home, treeOf(home).find((f) => /[\\/]bin[\\/]clang-tidy(\.exe)?$/.test(f)));
  const child = spawn(program, ['--checks=*', '--list-checks'], { cwd: home, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'ignore'] });
  let printed = '';
  child.stdout.setEncoding('utf8').on('data', (text) => { printed += text; });
  await once(child, 'close');
  const known = new Set(printed.split(/\s+/));
  const listed = [...DEFAULTS.error, ...DEFAULTS.warning];
  assert.deepEqual(listed.filter((rule) => !known.has(rule)), []);
  assert.equal(new Set(listed).size, listed.length);
});

test('code that needs a header it cannot see gets no finding for what is only unresolved, and the rest is still linted', NEEDS_CLANG_TIDY, (t) => {
  const r = lintRepo(t);
  const unresolved = ['#include <string>', '#include "thing.h"', 'class Walker : public Base {', ' public:', '  ~Walker() { delete map_; }', '  Map* map_;', '};', 'int run(int count, uint64_t* out) {',
    '  if (count) { std::add(1); } else { std::add(2); }', '  if (count > 2) { std::add(count); return true; }', '  switch (count) { case Kind::A: return 1; default: return 2; }', '  if (count > 1) { ++total_; if (count > 3) { count = 2; } }', '  out[0] = std::min(count, 2);', '  return false;', '}'];
  r.write({ 'src/a.cpp': [...unresolved, 'typedef int Count;', '#include "again.h"', 'int* none = 0;', ''].join('\n'), 'src/crlf.cpp': 'int one;\r\n// a\rb\r\ntypedef int Count;\r\n' });
  const report = r.quality('commit', { env: clangTidyEnv() });
  assert.deepEqual(ofRule(report, 'lint-failed'), []);
  assert.deepEqual(lintFindings(report).map((f) => `${ruleName(f)} ${f.file}:${f.line}`).sort(), ['modernize-use-nullptr src/a.cpp:18', 'modernize-use-using src/a.cpp:16', 'modernize-use-using src/crlf.cpp:3']);
});

test('no directive and no NOLINT outside a comment hides a finding from the real clang-tidy', NEEDS_CLANG_TIDY, (t) => {
  const r = lintRepo(t);
  const bad = path.join(tempDir(t), 'bad.h');
  fs.writeFileSync(bad, '}}}}{{{{\n');
  const hiding = [...DIRECTIVES.map(([, text]) => `${text.replaceAll('a.h', bad)}\n`), 'int a_NOLINT; ', 'int NOLINT_a; ', 'const char* s = "NOLINT"; ', 'int s_NOLINTBEGIN;\n'];
  r.write(Object.fromEntries(hiding.map((text, i) => [`src/f${i}.cpp`, `${text}class B { B(int); B() { B(1); } };\nint s_NOLINTEND;\n`])));
  const report = r.quality('commit', { env: clangTidyEnv(), args: ['--benchmark'] });
  const found = lintFindings(report).filter((f) => ruleName(f) === 'bugprone-undelegated-constructor').map((f) => f.file);
  assert.deepEqual(hiding.filter((_, i) => !found.includes(`src/f${i}.cpp`)), []);
});

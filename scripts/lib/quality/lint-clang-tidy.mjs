// quality/lint-clang-tidy.mjs: C++, linted by the clang-tidy that `somi linters install` downloaded, with the rules of
// scripts/vendor/linters/clang-tidy/defaults.json: those under `error` fail a change and those under `warning` advise. clang-tidy is given a
// copy of each file and a command line of its own, so it reads no .clang-tidy, compile database or header, of the repository or of this
// machine, and the same code gets the same findings everywhere. Code that uses a header therefore does not compile, and clang-tidy leaves
// the statements it cannot resolve out of what its rules see. So the defaults hold no rule that reports something as missing or unused.
// Where the user trusts the repository's own config, lint-clang-tidy-project.mjs gives each file its rules, options and command line.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { clangTidyBuild, isInstalled, noBuild } from './clang-tidy-build.mjs';
import { inert } from './cpp-directives.mjs';
import { markerPlaces } from './cpp-suppressions.mjs';
import { projectRuns } from './lint-clang-tidy-project.mjs';
import { firstLine } from './lint-files.mjs';
import { askRunner } from './lint-process.mjs';
import { ended, linterFile } from './lint-thread.mjs';
import { parseSource } from './parse.mjs';

const DEFAULTS = 'clang-tidy/defaults.json';
const RUNNER = fileURLToPath(new URL('./clang-tidy-runner.mjs', import.meta.url));
// A header is read as C++ too. A project's own standard is not known, so it is a recent one, with the GNU extensions many projects use.
const COMPILER = ['-x', 'c++', '-std=gnu++23', '--target=x86_64-unknown-linux-gnu', '--no-default-config', '-nostdinc', '-nostdinc++', '-ferror-limit=0'];
// Each run ends with a file that always has this one finding. A run without it did not finish or did not read its rules, whatever its exit
// code: clang-tidy ends with 1 for code that does not compile, for a config it cannot load, and for some of its own failures.
const PROOF = { name: 'somi-proof.cpp', text: 'typedef int Proof;\n', rule: 'modernize-use-using' };
// clang-tidy counts a lone carriage return as the end of a line, and the gate does not.
const LONE_RETURN = /\r(?!\n)/g;
const FINDING = /^(.+?):(\d+):\d+: (?:warning|error): (.*) \[([\w.-]+)[\w.,-]*\]\r?$/gm;
const COMPILER_RULE = /^clang-diagnostic-/;
const PROGRESS = /^\[\d+\/\d+\] Processing file (.+)\.\r?$/;
const NOISE = /^(\[\d+\/\d+\] Processing file |Error while processing |Found compiler error)/;

// clang-tidy obeys NOLINT in a string or inside a name as well as in a comment, and the gate reports only the last. So that nothing is
// switched off unreported, the others are spelt this way in the copy, and the messages have the name back.
const NOLINT = 'NOLINT';
const NOT_A_MARKER = 'NOL1NT';

async function markersRead(file, text) {
  const parsed = await parseSource(file, text);
  // The gate reads a file its parser gives no tree for, or one nested too deeply to walk, by line, so there no marker is kept.
  try { return parsed?.tree ? markerPlaces(parsed.tree.rootNode) : new Set(); } catch (e) { if (e instanceof RangeError) return new Set(); throw e; } finally { parsed?.tree?.delete(); }
}

async function withReadMarkers({ file, text }) {
  if (!text.includes(NOLINT)) return { file, text };
  const read = await markersRead(file, text);
  return { file, text: text.replaceAll(NOLINT, (word, at) => (read.has(at) ? word : NOT_A_MARKER)) };
}

// Why a run gave no report: the first line of its error that is its own and not the progress it prints there, and the file it was on.
function failure({ code, stderr }, originals) {
  const lines = stderr.split('\n');
  const current = originals.get(lines.map((l) => PROGRESS.exec(l)?.[1]).findLast(Boolean));
  const error = ended(lines.filter((l) => !NOISE.test(l)).join('\n'), code);
  return current ? new Error(`${firstLine(error)}, in ${current}`) : error;
}

// A run without a project's config prints each file's name in the temporary folder. One with it is of a single file, whose name is printed
// as its command line has it, and headers are left out of what it reports.
function findingsIn(run, { originals, alone, isOn, isError }) {
  const found = [...run.stdout.matchAll(FINDING)].map(([, name, line, message, rule]) => ({ name: path.basename(name) === PROOF.name || !alone ? name : run.names[0], line: Number(line), rule, message: message.replaceAll(NOT_A_MARKER, NOLINT), severity: isError(rule) ? 'error' : 'warning' }));
  if (!found.some((f) => f.name.endsWith(PROOF.name) && f.rule === PROOF.rule)) throw failure(run, originals);
  return found.filter((f) => originals.has(f.name) && !COMPILER_RULE.test(f.rule) && isOn(f.rule)).map(({ name, ...f }) => ({ file: originals.get(name), ...f }));
}

/** What clang-tidy finds in the files of one group, which share { config, database, isOn, isError }. */
async function lintGroup({ files, config, database, ...rules }) {
  // Some rules look at a file's extension, so its copy keeps it.
  const copies = files.map(({ file, text, path: at }, i) => ({ file, name: `${i}${path.extname(file).toLowerCase()}`, ...(database ? { path: at } : {}), text: inert(text.replace(LONE_RETURN, ' '), { includes: !database }) }));
  const request = {
    program: clangTidyBuild().program,
    options: ['--quiet', '--use-color=false', `--config=${config}`, ...(database ? ['-p', database, '--extra-arg=-ferror-limit=0'] : [])],
    ...(database ? { perRun: 1 } : { compiler: COMPILER }),
    files: copies.map(({ file, ...copy }) => copy),
    last: { name: PROOF.name, text: PROOF.text },
  };
  const originals = new Map(copies.flatMap(({ name, path: at, file }) => [[name, file], ...(at ? [[at, file]] : [])]));
  const runs = JSON.parse(await askRunner(process.execPath, [RUNNER], { request }));
  return runs.flatMap((run) => findingsIn(run, { originals, alone: Boolean(database), ...rules }));
}

async function lintCpp(given, root) {
  const files = [];
  for (const f of given) files.push(await withReadMarkers(f));
  const { error, warning } = JSON.parse(linterFile(DEFAULTS).toString('utf8'));
  const ours = { files, config: JSON.stringify({ Checks: ['-*', ...error, ...warning].join(',') }), isOn: () => true, isError: (rule) => error.includes(rule) };
  const groups = root ? projectRuns(files, { root, ours, rules: { error, warning, proof: PROOF.rule }, program: clangTidyBuild().program }) : [ours];
  const findings = [];
  // One group at a time, since each already uses every core.
  for (const group of groups) findings.push(...await lintGroup(group));
  return { findings, unreadable: [] };
}

function unavailable(env) {
  const build = clangTidyBuild(env);
  if (isInstalled(build)) return null;
  return `C++ is not linted: ${build.download ? 'clang-tidy is not installed. Run `somi linters install` to download it' : `${noBuild(build)}, so run the gate on one of those to lint it`}`;
}

export const CLANG_TIDY = Object.freeze({
  name: 'clang-tidy',
  title: 'clang-tidy',
  languages: new Set(['cpp']),
  /** Why it cannot run on this machine and what to do about it, or null when it can. */
  unavailable,
  run: lintCpp,
});

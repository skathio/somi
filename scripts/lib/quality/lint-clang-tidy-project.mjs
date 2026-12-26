// quality/lint-clang-tidy-project.mjs: a trusted repository's .clang-tidy over SoMi's rules. clang-tidy itself reads the file, so its format
// and InheritParentConfig mean what they always do, and SoMi's rules come before what it says. With a compile_commands.json in the root or
// build/, each file is linted with its own command line there, headers included. Without one the project's rules still hold, and the command
// line is SoMi's.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { firstLine } from './lint-files.mjs';
import { badConfig, configsAbove } from './lint-project.mjs';

const CONFIG = '.clang-tidy';
const DATABASE = 'compile_commands.json';
const NOT_READ = /^Error parsing /m;

// A string as clang-tidy prints it in YAML: in double quotes, in single ones, or bare.
function scalar(text) {
  if (text.startsWith('"')) return JSON.parse(text);
  return text.startsWith("'") ? text.slice(1, -1).replaceAll("''", "'") : text;
}

// Every config starts from `-*` to leave clang-tidy's own defaults out, so the last one is a start and says nothing of SoMi's rules.
function globsIn(text) {
  const globs = text.split(/[,\n]/).map((g) => g.trim()).filter(Boolean);
  return globs.slice(globs.lastIndexOf('-*') + 1);
}

/** Whether the last of `globs` that matches a rule turns it on. */
function turnsOn(globs, rule) {
  const last = globs.findLast((g) => new RegExp(`^${g.replace(/^-/, '').replace(/[^\w*-]/g, '\\$&').replaceAll('*', '.*')}$`).test(rule));
  return last !== undefined && !last.startsWith('-');
}

/** The project's { checks, asErrors, options } as clang-tidy reads them, where options is the YAML of its CheckOptions. */
function printedConfig(program, config, ours) {
  // An option is printed only for a rule that is on, and the project may set one for a rule of SoMi's.
  const added = `,${ours.join(',')}`;
  const r = spawnSync(program, ['--dump-config', `--checks=${ours.join(',')}`, path.join(path.dirname(config), 'any.cpp'), '--'], { cwd: path.dirname(config), encoding: 'utf8', windowsHide: true });
  // A config it cannot parse is passed over with a line on its error output and an exit code of 0.
  if (r.status !== 0 || NOT_READ.test(r.stderr)) throw new Error(firstLine(r.error ?? r.stderr));
  const setting = (name) => scalar(new RegExp(`^${name}: +(.*)$`, 'm').exec(r.stdout)?.[1] ?? '');
  return { checks: globsIn(setting('Checks').slice(0, -added.length)), asErrors: globsIn(setting('WarningsAsErrors')), options: /^CheckOptions:.*\n(?: .*\n)*/m.exec(r.stdout)?.[0] ?? '' };
}

function readConfig(program, { root, config, ours }) {
  try { return printedConfig(program, config, ours); } catch (e) { throw badConfig(root, config, e); }
}

function databaseIn(root) {
  const folder = [root, path.join(root, 'build')].find((at) => fs.existsSync(path.join(at, DATABASE)));
  if (!folder) return null;
  const file = path.join(folder, DATABASE);
  // clang-tidy goes on without command lines when it cannot read the file, so it is read here first.
  try { JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw badConfig(root, file, e); }
  return folder;
}

function projectConfig(config, { root, rules, program }) {
  const { error, warning, proof } = rules;
  const defaults = [...error, ...warning];
  const theirs = readConfig(program, { root, config, ours: defaults });
  const checks = [...defaults, ...theirs.checks];
  return {
    // The rule that proves a run was made stays on for the file it is about, and isOn leaves it out where the project turned it off.
    config: `Checks: ${JSON.stringify(['-*', ...checks, proof].join(','))}\nHeaderFilterRegex: "^$"\n${theirs.options}`,
    isOn: (rule) => rule !== proof || turnsOn(checks, rule),
    isError: (rule) => turnsOn([...error, ...theirs.asErrors], rule),
  };
}

/** The groups of files to lint alike, each { files, config, database, isOn, isError }: those with no .clang-tidy above them as `ours`, and the others by the nearest one. */
export function projectRuns(files, { root, ours, rules, program }) {
  const groups = Map.groupBy(files, ({ file }) => configsAbove(root, file, [CONFIG])[0]);
  return [...groups].map(([config, group]) => (config
    ? { files: group.map((f) => ({ ...f, path: path.join(root, f.file) })), database: databaseIn(root), ...projectConfig(config, { root, rules, program }) }
    : { ...ours, files: group }));
}

// What the linter tests share. They run the gate as a person does, through `somi quality`, in a repository of their own with a home folder
// of their own, so nothing here depends on how the linters are called. A plant is a file full of habits the default configs are there
// to find: a test never says which of them a config must report, only that some fail, some advise, and each is on the line it is about.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { REPO, makeRepo, writeFiles } from './helpers.mjs';

export const CLI_IN = (plugin) => path.join(plugin, 'scripts', 'somi.mjs');
const GIT = { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
export const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, env: { ...process.env, ...GIT }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
export const commitAll = (dir, message = 'more') => { git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', message); };

export function tempDir(t, name = 'somi-lint-') {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** An environment whose every user folder is under `home`, with no way out to the network. */
export const homeEnv = (home) => ({
  HOME: home, USERPROFILE: home, XDG_DATA_HOME: path.join(home, 'data'), XDG_CACHE_HOME: path.join(home, 'cache'), XDG_CONFIG_HOME: path.join(home, 'config'), XDG_STATE_HOME: path.join(home, 'state'),
  APPDATA: path.join(home, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
  HTTPS_PROXY: 'http://127.0.0.1:9', https_proxy: 'http://127.0.0.1:9', HTTP_PROXY: 'http://127.0.0.1:9', http_proxy: 'http://127.0.0.1:9',
});

export function runCli(dir, args, { env = {}, plugin = REPO } = {}) {
  const r = spawnSync(process.execPath, [CLI_IN(plugin), ...args], { cwd: dir, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, env: { ...process.env, SOMI_GLOBAL_CONFIG: '', SOMI_HOST: 'claude', ...env } });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch { /* a refusal prints no JSON */ }
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, json };
}

/** A repository on a branch of its own, whose first commit, on main, holds `files`. */
export function lintRepo(t, files = {}) {
  const dir = fs.realpathSync(makeRepo(t, { 'README.txt': 'base\n', '.gitignore': '.somi/state\n.somi/audit.log\n', ...files }));
  git(dir, 'checkout', '-q', '-b', 'work');
  const home = tempDir(t, 'somi-lint-home-');
  const quality = (scope, { global, env = {}, args = [], plugin } = {}) => {
    const file = path.join(home, 'global-config.json');
    if (global !== undefined) fs.writeFileSync(file, JSON.stringify(global));
    const r = runCli(dir, ['quality', '--scope', scope, ...args], { plugin, env: { ...homeEnv(home), SOMI_GLOBAL_CONFIG: global === undefined ? '' : file, ...env } });
    assert.ok(r.json, `the gate printed its report: exit ${r.status}: ${r.stderr}`);
    return { ...r.json, status: r.status };
  };
  return { dir, home, write: (more) => writeFiles(dir, more), commit: () => commitAll(dir), quality };
}

// ------------------------------------------------------------------------------------------------- findings

const listed = (report) => [...report.violations.map((f) => ({ ...f, severity: 'error' })), ...report.warnings.map((f) => ({ ...f, severity: 'warning' }))];
/** Every linter's findings, or one linter's, each with the severity its list means: a violation is an error and a warning is advice. */
export const lintFindings = (report, linter = '') => listed(report).filter((f) => f.rule.startsWith(`lint:${linter}`));
export const ofRule = (report, rule) => listed(report).filter((f) => f.rule === rule);
export const ruleName = (finding) => finding.rule.replace(/^lint:[^/]+\//, '');
export const placed = (findings) => findings.map((f) => `${f.severity} ${f.rule} ${f.file}:${f.line}`).sort();
/** The same findings with their file left out, to compare one text in two files. */
export const inAnyFile = (findings) => findings.map((f) => `${f.severity} ${f.rule} ${f.line}`).sort();

/** Each finding has the shape the request states, and those on a planted habit are on that habit's line. */
export function assertShape(findings, { linter, file, plant }) {
  const lines = plant.text.split('\n');
  for (const f of findings) {
    const shown = JSON.stringify(f);
    assert.match(f.rule, new RegExp(`^lint:${linter}/\\S+$`), shown);
    assert.equal(f.file, file, shown);
    assert.ok(Number.isInteger(f.line) && f.line >= 1 && f.line <= lines.length, shown);
    assert.ok(typeof f.message === 'string' && f.message.trim() !== '', shown);
    const at = plant.habits[ruleName(f).split('/').at(-1)];
    if (at !== undefined) assert.ok(lines[f.line - 1].includes(at), `${f.rule} is about ${at}, not line ${f.line}: ${lines[f.line - 1]}`);
  }
  assert.ok(findings.some((f) => Object.hasOwn(plant.habits, ruleName(f).split('/').at(-1))), `a planted habit is found: ${placed(findings).join(', ') || 'nothing'}`);
}

/** One linter's plant fails with its errors, advises with its warnings, and is silent on every line the change did not add. */
export function assertScopes(t, { linter, ext, plant, env }) {
  const [old, middle, fresh] = ['old', 'middle', 'fresh'].map((name) => `src/${name}${ext}`);
  const r = lintRepo(t, { [old]: plant.text });
  r.write({ [middle]: plant.text });
  r.commit();
  const lines = plant.text.split('\n');
  const edited = [...lines.slice(0, plant.insertAfter), plant.inserted, ...lines.slice(plant.insertAfter)].join('\n');
  r.write({ [fresh]: plant.text, [old]: edited });
  const at = Object.fromEntries(['commit', 'pr', 'repo'].map((scope) => [scope, r.quality(scope, { env })]));
  const found = (scope, file) => lintFindings(at[scope], linter).filter((f) => f.file === file);
  const whole = found('commit', fresh);
  assertShape(whole, { linter, file: fresh, plant });
  assert.deepEqual([...new Set(whole.map((f) => f.severity))].sort(), ['error', 'warning'], 'the plant holds an error and a warning');
  assert.deepEqual([at.commit.ok, at.commit.status], [false, 1], 'an error fails the gate');
  for (const scope of ['commit', 'pr']) {
    const inserted = found(scope, old);
    assert.ok(inserted.length > 0, `${scope}: the added line is linted`);
    assert.deepEqual([...new Set(inserted.map((f) => f.line))], [plant.insertAfter + 1], `${scope}: a finding on an old line is silent`);
  }
  assert.deepEqual(found('commit', middle), [], 'what an earlier commit added is not this commit\'s');
  for (const [scope, file] of [['pr', middle], ['pr', fresh], ['repo', middle], ['repo', fresh]]) assert.deepEqual(inAnyFile(found(scope, file)), inAnyFile(whole), `${scope} ${file}`);
  assert.ok(new Set(found('repo', old).map((f) => f.line)).size > 1, 'the report on the whole codebase holds the old lines too');
  for (const scope of Object.keys(at)) assert.deepEqual([ofRule(at[scope], 'lint-failed'), ofRule(at[scope], 'lint-unavailable')], [[], []], scope);
}

// ------------------------------------------------------------------------------------------------- the plants

const SCRIPT = (input, rows, returns) => `export function plant(${input}, ${rows})${returns} {
  var legacy = 1;
  let fixed = 2;
  if (input == 'a') legacy = 3;
  rows = rows;
  if (fixed === fixed) legacy += 1;
  const twice = { a: 1, a: 2 };
  if (typeof input === 'strnig') legacy += 1;
  if (input === NaN) legacy += 2;
  if (!!input) legacy += 4;
  const gap = [1, , 2];
  eval(input);
  return [legacy, twice, gap];
}
`;
const SCRIPT_HABITS = {
  'no-var': 'var ', 'prefer-const': 'let fixed', eqeqeq: '==', 'no-self-assign': 'rows = rows', 'no-self-compare': 'fixed === fixed', 'no-dupe-keys': 'a: 1, a: 2', 'valid-typeof': 'strnig',
  'use-isnan': 'NaN', 'no-extra-boolean-cast': '!!input', 'no-sparse-arrays': '[1, , 2]', 'no-eval': 'eval(',
};
const script = (text) => ({ text, habits: SCRIPT_HABITS, insertAfter: 4, inserted: '  if (input == NaN) { var again = input; eval(again); }' });
const VIEW = 'export const View = (props) => <p className="row">{props.text}</p>;\n';
const TYPED_VIEW = 'export const View = (props: { text: string }) => <p className="row">{props.text}</p>;\n';
const JS = SCRIPT('input', 'rows', '');
const TS = SCRIPT('input: any', 'rows: number[]', ': unknown[]');
export const JS_PLANT = script(JS);
export const SCRIPT_PLANTS = { '.js': JS_PLANT, '.mjs': JS_PLANT, '.cjs': script(JS.replace('export ', '')), '.jsx': script(`${JS}${VIEW}`), '.ts': script(TS), '.mts': script(TS), '.cts': script(TS), '.tsx': script(`${TS}${TYPED_VIEW}`) };

export const PY_PLANT = {
  text: `def plant(value, rows=[]):
    if value == None:
        return 1
    if type(value) == type(rows):
        return 2
    if value is 'a':
        return 3
    if not value in rows:
        return 4
    label = f'plain'
    double = lambda x: x * 2
    if value == True:
        return 5
    table = {'a': 1, 'a': 2}
    assert (value, 'never fails')
    for key in table.keys():
        rows.append(key)
    return [label, double, table]
`,
  habits: { B006: 'rows=[]', E711: 'None', E712: 'True', E721: 'type(', F632: "is 'a'", E713: 'not value in', F541: "f'plain'", E731: 'lambda', F601: "'a': 1, 'a': 2", F631: 'assert (', SIM118: '.keys()' },
  insertAfter: 1,
  inserted: '    if value == None and type(value) == type(rows) and value is \'b\': return 9',
};

export const CS_PLANT = {
  text: `using System;
using Missing.Package;

namespace App
{
    public class Plant
    {
        public int Run(bool ready, string name, int count)
        {
            if (ready == true) { count = count + 1; }
            if (!(count == 3)) { count = count + 2; }
            bool open = ready ? true : false;
            string label = name.ToString();
            if (name == "") { count = count + 3; }
            string text = $"plain";
            if (open) { if (ready) { count = count + 4; } }
            try { count = int.Parse(label); }
            catch (Exception ex) { throw ex; }
            object boxed = (object)Client.Load(text);
            if (boxed != null && boxed is string) { count = count + 5; }
            return count;
        }
    }
}
`,
  habits: { RCS1049: '== true', RCS1068: '!(count', RCS1104: '? true : false', RCS1097: 'ToString()', RCS1058: 'count = count', RCS1061: 'if (open)', RCS1044: 'throw ex', RCS1214: '$"plain"', RCS1156: '== ""' },
  insertAfter: 9,
  inserted: '            if (ready == true) { bool shut = ready ? true : false; count = count + 6; if (!(count == 7)) { throw new Exception($"plain"); } }',
};

export const CPP_PLANT = {
  text: `#include <vector>
#include "missing/header.h"

typedef int Count;

class Plant {
 public:
  int Run(bool ready, int count, int* slot);
};

int Plant::Run(bool ready, int count, int* slot) {
  if (ready == true) { count += 1; }
  if (slot == 0) { return 0; }
  int* other = 0;
  if (count = 3) { count += 2; }
  if (count > 4);
  bool open = ready ? true : false;
  float half = (float)count;
  if (open) { return 1; } else { count += 3; }
  if (count > 9) { count += 4; } else { count += 4; }
  goto done;
done:
  return other == slot ? count : (int)half;
}
`,
  habits: {
    'readability-simplify-boolean-expr': 'true', 'modernize-use-using': 'typedef', 'bugprone-assignment-in-if-condition': 'count = 3', 'bugprone-suspicious-semicolon': 'count > 4', 'modernize-use-nullptr': '0',
    'readability-else-after-return': 'else', 'bugprone-branch-clone': 'count > 9', 'cppcoreguidelines-avoid-goto': 'goto', 'google-readability-casting': '(', 'cppcoreguidelines-pro-type-cstyle-cast': '(',
  },
  insertAfter: 11,
  inserted: '  if (ready == true) { bool shut = ready ? true : false; if (count = 7) { return 1; } else { return shut; } }',
};

// ------------------------------------------------------------------------------------------------- tools this machine may lack

export const HAS_SDK = (() => {
  const r = spawnSync('dotnet', ['--list-sdks'], { encoding: 'utf8' });
  return r.status === 0 && r.stdout.split('\n').some((l) => Number(/^(\d+)\./.exec(l)?.[1]) >= 8);
})();
export const NEEDS_SDK = HAS_SDK ? {} : { skip: 'no .NET SDK 8 or later on this machine' };
// clang-tidy is a download, so the tests that run the real one are asked for: SOMI_TEST_CLANG_TIDY=1 installs it once, with SoMi's own
// command, into a folder the test run removes. Asked for and not installed is a failure, never a skip.
export const NEEDS_CLANG_TIDY = process.env.SOMI_TEST_CLANG_TIDY === '1' ? {} : { skip: 'set SOMI_TEST_CLANG_TIDY=1 to download clang-tidy and run this' };

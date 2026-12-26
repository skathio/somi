// quality/clang-tidy-runner.mjs: the process lint-clang-tidy.mjs starts clang-tidy through. It reads one request, a line of JSON:
// { program, options, compiler, files, last, perRun }, writes the files, each { name, text, path }, to a folder of its own, runs clang-tidy
// over them with as many processes as the machine has cores, and prints [{ names, code, stdout, stderr }] with that folder's path taken out.
// `last` ends every run. A file with a `path` is linted as the one at that path, with this text in its place, and without `compiler` the
// options say where each file's command line is found.
// When its input closes or it is told to stop, the gate is gone: it stops what it started and removes the folder.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';

// Few enough for the names to fit on a command line everywhere, and for the runs to end at about the same time.
const FILES_PER_RUN = 20;
const running = new Set();
const folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'somi-clang-tidy-')));

function clean() {
  for (const child of running) child.kill('SIGKILL');
  fs.rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
}
function stop() {
  clean();
  process.exit(1);
}

// What puts each text in the place of the file it is linted as, in the format of clang's --vfsoverlay.
function overlay(files) {
  const moved = files.filter((f) => f.path);
  if (moved.length === 0) return [];
  const file = path.join(folder, 'overlay.json');
  fs.writeFileSync(file, JSON.stringify({ version: 0, 'use-external-names': false, roots: moved.map((f) => ({ type: 'file', name: f.path, 'external-contents': path.join(folder, f.name) })) }));
  return [`--vfsoverlay=${file}`];
}

function run({ program, options, compiler }, files) {
  const names = files.map((f) => f.name);
  const child = spawn(program, [...options, ...files.map((f) => f.path ?? path.join(folder, f.name)), ...(compiler ? ['--', ...compiler] : [])], { cwd: folder, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  running.add(child);
  const output = { stdout: '', stderr: '' };
  for (const name of Object.keys(output)) child[name].setEncoding('utf8').on('data', (text) => { output[name] += text; });
  return new Promise((resolve) => {
    const done = (code) => {
      running.delete(child);
      const shown = Object.entries(output).map(([name, text]) => [name, text.replaceAll(`${folder}${path.sep}`, '')]);
      resolve({ names, code, ...Object.fromEntries(shown) });
    };
    child.once('error', (e) => { output.stderr += e.message; done(e.code); });
    child.once('close', (code, signal) => done(code ?? signal));
  });
}

async function answer({ perRun = FILES_PER_RUN, ...request }) {
  for (const { name, text } of [...request.files, request.last]) fs.writeFileSync(path.join(folder, name), text);
  const options = [...request.options, ...overlay(request.files)];
  const files = [...request.files];
  const waiting = [];
  while (files.length > 0) waiting.push([...files.splice(0, perRun), request.last]);
  const runs = [];
  const work = async () => { while (waiting.length > 0) runs.push(await run({ ...request, options }, waiting.shift())); };
  await Promise.all(Array.from({ length: os.availableParallelism() }, work));
  clean();
  process.stdout.write(JSON.stringify(runs), () => process.exit(0));
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, stop);
const input = createInterface({ input: process.stdin });
input.once('line', (line) => answer(JSON.parse(line)).catch((e) => { process.stderr.write(`${e.message}\n`, stop); }));
input.once('close', stop);

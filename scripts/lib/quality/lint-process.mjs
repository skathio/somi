// quality/lint-process.mjs: a linter that runs in a process of its own, started through a runner. The runner's input holds the request and
// stays open until the runner ends: when the gate is stopped the input closes, and the runner stops too, so the gate's time limit leaves
// nothing running.

import { spawn } from 'node:child_process';
import { ended } from './lint-thread.mjs';

/** What a runner prints when it is handed `request` as one line of JSON. It rejects when the runner cannot start or fails. */
export function askRunner(command, args, { request, ...options }) {
  const child = spawn(command, args, { ...options, windowsHide: true });
  const output = { stdout: '', stderr: '' };
  for (const name of Object.keys(output)) child[name].setEncoding('utf8').on('data', (text) => { output[name] += text; });
  child.stdin.on('error', () => { /* it ended before it read its input, which its exit code tells */ });
  child.stdin.write(`${JSON.stringify(request)}\n`);
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => (code === 0 ? resolve(output.stdout) : reject(ended(output.stderr, code ?? signal))));
  });
}

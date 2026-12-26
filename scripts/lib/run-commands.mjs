// run-commands.mjs: `somi run`, which a check of the staged workflow calls. It runs each command in turn, even after one fails, so commands
// that share a folder or a port never overlap, and reports the exit codes itself, so no model has to read them off the output.
//
// It runs whatever it is given, with the caller's rights, so only the CLI calls it, from a shell the host's own permissions, SoMi's hooks and
// the OS sandbox cover. The MCP server runs outside the sandbox and must never reach this module.

import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { parseArgs } from 'node:util';
import { StateError } from './state.mjs';

const OUTPUT_CAP = 600;
const NO_SHELL = 127;
// What a shell reports for a command a signal ended. The number itself does not matter, only that it is not 0.
const SIGNALLED = 128;

// Keeps only the end of what a command prints, so one that prints without end costs no memory.
function tailOf(streams) {
  let tail = '';
  for (const stream of streams) {
    const decoder = new StringDecoder('utf8');
    stream.on('data', (chunk) => { tail = (tail + decoder.write(chunk)).slice(-OUTPUT_CAP * 2); });
  }
  return () => tail.trim().slice(-OUTPUT_CAP);
}

function runOne(root, command, env) {
  return new Promise((resolve) => {
    const child = spawn('sh', ['-c', command], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const tail = tailOf([child.stdout, child.stderr]);
    child.on('error', (e) => resolve({ exit: NO_SHELL, output: e.message }));
    child.on('close', (code) => { const exit = code ?? SIGNALLED; resolve(exit === 0 ? { exit } : { exit, output: tail() }); });
  });
}

/** Runs shell commands one after another in `root`: { ran: [{ exit, output? }] }, in the order given, with output only where one failed. */
async function runCommands(root, commands, env = process.env) {
  // A test runner's child marker in the environment would make a test run report nothing, so it is dropped.
  const { NODE_TEST_CONTEXT: _child, ...clean } = env;
  const ran = [];
  for (const command of commands) ran.push(await runOne(root, command, clean));
  return { ran };
}

/** `somi run -- <command>...`. Failed commands are in what it returns, so the relay never takes one for a run that failed. */
export function runCommand(root, args) {
  const { positionals } = parseArgs({ args, allowPositionals: true });
  if (positionals.length === 0 || positionals.some((c) => c.trim() === '')) throw new StateError('run takes one or more shell commands, each quoted as one argument');
  return runCommands(root, positionals);
}

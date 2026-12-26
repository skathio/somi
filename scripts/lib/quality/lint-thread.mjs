// quality/lint-thread.mjs: runs a vendored linter in a worker thread. A thread keeps what a linter does to its own globals, output and exit
// away from the gate's report, and ends with the gate's process, so the gate's time limit stops a linter that never ends and nothing is
// left running. Each file is checked against its manifest here, and the thread is handed the bytes that were checked, not a path.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { firstLine } from './lint-files.mjs';
import { verifiedFile } from './parse.mjs';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'vendor', 'linters');
const WORKER = new URL('./lint-worker.mjs', import.meta.url);

/** The bytes of a vendored linter's file, checked against the linters' manifest. */
export const linterFile = (name) => verifiedFile(name, DIR);

/** What the manifest says of each of one linter's files, by the file's name. */
export function linterFiles(linter) {
  const { files } = JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8'));
  return Object.fromEntries(Object.entries(files).filter(([name]) => name.startsWith(`${linter}/`)));
}

/** The error of a linter that ended without a report: the first line it wrote to its error output, or how it ended when it wrote nothing. */
export function ended(stderr, code) {
  const line = firstLine(stderr);
  return new Error(line || `it ended with code ${code} and gave no report`);
}

/**
 * What `linter` reports on `files`, each { file, text }, with the vendored files named in `vendored`: { findings, unreadable }. `root` is the
 * repository's when its own config is trusted, and null when it is not. It rejects when a file does not match its manifest, and when the linter crashes or ends without a report.
 */
export async function lintInThread(linter, { vendored, files, root }) {
  const bytes = Object.fromEntries(vendored.map((name) => [name, linterFile(name)]));
  const worker = new Worker(WORKER, { workerData: { linter, vendored: bytes, files, root }, stdout: true, stderr: true });
  try {
    return await new Promise((resolve, reject) => {
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.once('exit', (code) => reject(ended(String(worker.stderr.read() ?? ''), code)));
    });
  } finally { await worker.terminate(); }
}

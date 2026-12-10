// quality/env-reads.mjs: env-read (Clean Code G35: keep configurable data at high levels), in JavaScript, TypeScript and Python
// product code. A read of the environment the change added, process.env or os.environ and os.getenv, outside the modules whose work is
// to configure the program. Those are fixed here, not configured, so a project cannot widen them: a file whose name starts with config,
// settings or env, and the entry points index, main, __main__, cli and server.

import path from 'node:path';
import { inAdded } from './findings.mjs';
import { descendants, flag, lineOf } from './nodes.mjs';

const READS = /^(process\.env|os\.environ|os\.getenv)$/;
const ACCESS = new Set(['member_expression', 'attribute']);
const DESIGNATED = /^(config|settings|env)|^(index|main|__main__|cli|server)$/i;

const designated = (file) => DESIGNATED.test(path.posix.basename(file).replace(/\..*$/, ''));

/** env-read on one file the change touched: { file, tree, added, language, test }. */
export function scoreEnvReads(ctx, { file, tree, added, language, test }) {
  if (test || language === 'c-sharp' || designated(file)) return;
  for (const n of descendants(tree.rootNode, ACCESS)) {
    if (READS.test(n.text.replace(/\s+/g, '')) && inAdded(added, lineOf(n))) flag(ctx, file, n, 'env-read');
  }
}

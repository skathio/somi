#!/usr/bin/env node
// SessionStart hook: hands the model the code-craft rules at session start and after compaction, so work done without calling
// somi_route follows them too. It is a hook of its own because a host caps each hook's context: Claude Code replaces a string over
// 10,000 characters with a short preview, and the digest with the decisions ledger already comes close. Workers and reviewers start
// without this context, so the build, debug, refactor and review routes still attach the skill.

import fs from 'node:fs';
import path from 'node:path';
import { pluginRoot, runHook } from '../lib/common.mjs';

runHook(() => {
  const root = pluginRoot();
  if (root === null) return;
  const context = fs.readFileSync(path.join(root, 'library', 'skills', 'code-craft.md'), 'utf8').trim();
  // Copilot CLI reads the top-level field and Claude Code the nested one. Each ignores the other's.
  process.stdout.write(`${JSON.stringify({ additionalContext: context, hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: context } })}\n`);
});

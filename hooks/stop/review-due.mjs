#!/usr/bin/env node
// Stop, on Claude Code and Copilot CLI, which both run the plugin's hooks: before the agent ends a turn, the diff decides whether a
// review is due and whether the change meets the quality limits, so the model does not have to remember either. When the gate fails, or
// a signal fired and no review covers the change, the turn goes on once with the reasons: the quality failures first, so the review
// reads the code that is finished. It asks once per tree, so it never loops, and when it cannot read the repository it lets the turn end.
// A turn that changed nothing, such as a question, ends at once: the gate reads the whole branch, and on a large one that takes a while.
// While the user has paused the work, a turn ends at once too: sending it on to fix or review would undo the pause. The check runs again
// at the end of the first turn after /somi-resume, and the pull request text is refused as before.

import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../../scripts/lib/config-files.mjs';
import { snapshotTree, stateIsTracked } from '../../scripts/lib/git-tree.mjs';
import { somiCommand } from '../../scripts/lib/advisor.mjs';
import { clangTidyOffer } from '../../scripts/lib/clang-tidy-offer.mjs';
import { qualityStep } from '../../scripts/lib/quality/run.mjs';
import { activePause } from '../../scripts/lib/pause.mjs';
import { reviewPlan } from '../../scripts/lib/reviews.mjs';
import { statePaths, writeStateFile } from '../../scripts/lib/state.mjs';
import { detectHost } from '../../scripts/lib/tiers.mjs';
import { projectRoot, readPayload, runHook } from '../lib/common.mjs';

// State committed to the repository is not trusted, and paused work waits for /somi-resume.
const notNow = (root) => (!process.env.SOMI_STATE_DIR && stateIsTracked(root)) || activePause(root) !== null;

// A linter the user could have is offered once a session, until they say yes or no.
function linterOffer(root, quality, { session, read }) {
  const offered = path.join(statePaths(root).dir, 'linter-offered.json');
  const offer = quality.unavailable?.includes('clang-tidy') ? clangTidyOffer(somiCommand, process.env) : null;
  const before = read(offered);
  if (!offer || (before && before.session === session)) return null;
  try { writeStateFile(root, offered, `${JSON.stringify({ session })}\n`); } catch { return null; }
  return `SoMi: ${offer}`;
}

runHook(() => {
  const payload = readPayload();
  if (payload.stop_hook_active === true || payload.agent_id) return;
  const root = projectRoot();
  if (root === null) return;
  const asked = path.join(statePaths(root).dir, 'review-asked.json');
  const read = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
  const session = payload.session_id ?? payload.sessionId ?? null;
  let plan;
  try {
    if (notNow(root)) return;
    const tree = snapshotTree(root);
    const turn = read(statePaths(root).turn);
    if (turn?.tree === tree && turn.session === session) return;
    if (read(asked)?.tree === tree) return;
    let loaded = { config: {}, global: { config: {} }, project: { config: {} } };
    try { loaded = loadConfig(root); } catch { /* built-in signals still apply */ }
    plan = reviewPlan({ root, env: process.env, config: loaded.config, configLayers: [loaded.global.config ?? {}, loaded.project.config ?? {}], host: detectHost(), now: () => new Date().toISOString() });
  } catch { return; }
  // The tree is marked before the gate runs, so a host that stops the hook part way does not start the same gate again every turn.
  try { writeStateFile(root, asked, `${JSON.stringify({ tree: plan.tree })}\n`); } catch { return; }
  const quality = qualityStep(root, { scope: 'pr', env: process.env });
  // A gate that could not run is not a pass, and there is nothing in the code to fix for it, so the user hears why.
  const qualityReason = quality.error
    ? `SoMi: the quality gate could not check this change: ${quality.error}. That is not a pass. Tell the user, and do not change code for it.`
    : `SoMi: this change is over the quality limits:\n${quality.failures.join('\n')}\nRefactor until \`${somiCommand('quality --scope pr')}\` passes, with the tests still green. Do not add a somi-gate-allow exemption to get past it: that is the user's call. If a limit cannot be met, or the code over it is not code you wrote in this conversation, tell the user which and why instead.`;
  const offer = linterOffer(root, quality, { session, read });
  const reasons = [
    ...(quality.ok ? [] : [qualityReason]),
    ...(plan.needed ? [`SoMi: this change needs a review before it is finished (${plan.signals.join(', ')}). Call somi_review, start the reviewers it names with their briefs, and record what they return. If the user said not to review, tell them it is due and stop.`] : []),
    ...(offer ? [offer] : []),
  ];
  if (reasons.length === 0) return;
  process.stdout.write(`${JSON.stringify({ decision: 'block', reason: reasons.join('\n\n') })}\n`);
});

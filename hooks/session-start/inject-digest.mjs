#!/usr/bin/env node
// SessionStart hook: hands the model the rules digest, the CLI's path and the decision ledger at session start and after compaction, and warns when the sandbox is off. The
// digest is deliberately not injected on every turn, because that repeats its cost each turn and adds nothing new.

import fs from 'node:fs';
import path from 'node:path';
import { pluginRoot, projectRoot, readPayload, runHook } from '../lib/common.mjs';
import { globalConfigPath, readConfigFile } from '../../scripts/lib/config-files.mjs';
import { sandboxSettings, settingsWarnings } from '../../scripts/lib/doctor.mjs';
import { stateIsTracked } from '../../scripts/lib/git-tree.mjs';
import { copilotWorkflowsOn, installCopilotExtension, isInside } from '../../scripts/lib/init.mjs';
import { readLedger } from '../../scripts/lib/ledger.mjs';
import { activePause } from '../../scripts/lib/pause.mjs';
import { planStatus } from '../../scripts/lib/plan.mjs';
import { listShards } from '../../scripts/lib/shards.mjs';
import { detectHost } from '../../scripts/lib/tiers.mjs';
import { updateNotice } from '../../scripts/lib/update-notice.mjs';

// Compaction drops rules and scope limits first. This hook fires on compaction too, so the ledger comes back every time.
function projectParts(project) {
  if (!project) return [];
  const parts = [];
  try {
    const ledger = process.env.SOMI_STATE_DIR || !stateIsTracked(project) ? readLedger(project) : '';
    if (ledger) parts.push(`Decisions and limits for the open work:\n${ledger}`);
    const plan = planStatus(project);
    if (plan?.next) parts.push(`An open plan is in the project at .somi/plan.md: ${plan.done} of ${plan.total} milestones done. Tell the user if it is relevant to what they ask.`);
    const held = listShards({ root: project }).filter((b) => b.state !== 'ok');
    if (held.length > 0) parts.push(`Connected steps needing attention: ${held.map((b) => `${b.ref} (${b.state})`).join(', ')}. Run \`somi slot --list\` for the detail if the user asks.`);
  } catch { /* a bad state file must not stop a session starting */ }
  return parts;
}

// A pause left behind turns off the end-of-turn check, so a new session hears about it, and the user can pick it up or drop it.
function pausedPart(project) {
  try {
    const trusted = project && (process.env.SOMI_STATE_DIR || !stateIsTracked(project));
    const pause = trusted && activePause(project);
    return pause ? [`Work in this project was paused at ${pause.asked_at} with /somi-pause, so SoMi's end-of-turn quality and review check waits until it resumes. Tell the user once: /somi-resume picks it up, and \`somi resume --clear\` drops it.`] : [];
  } catch { return []; }
}

// Copilot loads a workflow only from an extension, so the user's copy is written here, where a missing step would otherwise surface
// as /somi-deliver failing. It is said only when it was written, because a session that started before then does not have it yet.
// A copy inside the project, such as a vendored one, serves only that project, so it does not become every project's.
function copilotWorkflows(root, project) {
  if (isInside(project, root)) return [];
  try {
    const file = globalConfigPath();
    if (!copilotWorkflowsOn(file ? readConfigFile(file) : null)) return [];
    const { written } = installCopilotExtension({ pluginRoot: root });
    return written ? ['SoMi just registered its staged workflow, /somi-deliver, with Copilot CLI for every project. It loads from the next session or after /clear. Mention it only if the user asks for /somi-deliver.'] : [];
  } catch { return []; }
}

runHook(() => {
  const payload = readPayload();
  const root = pluginRoot();
  if (root === null) return;
  const host = detectHost();
  const parts = [fs.readFileSync(path.join(root, 'rules', 'digest.md'), 'utf8').trim()];
  parts.push(`SoMi CLI: \`node "${path.join(root, 'scripts', 'somi.mjs')}"\`, written as \`somi\` in SoMi's commands.`);
  const warnings = settingsWarnings(host, sandboxSettings({ host, root: projectRoot() }));
  if (warnings.length > 0) parts.push(`WARNING: the OS sandbox, SoMi's security boundary, needs attention: ${warnings[0]}. Hooks are tripwires, not a boundary. Tell the user once, in one line, and do not repeat it. If they ask for the detail, run \`somi doctor\` and relay it.`);
  parts.push(...projectParts(projectRoot()), ...pausedPart(projectRoot()));
  if (host === 'copilot') parts.push(...copilotWorkflows(root, projectRoot()));
  const notice = updateNotice();
  if (notice) parts.push(notice);
  // Claude Code names the active agent here. Copilot CLI does not, so there the model is told how to tell from its own instructions.
  if (host === 'claude' && !/(^|:)somi(-main)?$/.test(payload?.agent_type ?? '')) parts.push('SoMi is not the active agent in this session, so plain prompts are not routed and tiers apply only under `/somi` and SoMi commands. Tell the user once, and mention that starting with `--agent somi:somi` routes every request, and that /somi-config can run it on the model they choose.');
  if (host === 'copilot') parts.push('Unless your own instructions already tell you to call somi_route for work, SoMi is not the active agent here, so plain prompts are not routed and tiers apply only under `/somi` and SoMi commands. Then tell the user once that starting with `copilot --agent somi:somi`, or `/agent somi` in a session, routes every request.');
  // Copilot CLI gives an MCP server no project root, so the tool takes it from the session.
  if (host === 'copilot' && payload?.cwd) parts.push(`Pass project_dir "${payload.cwd}" on every SoMi tool call.`);
  const context = parts.join('\n\n');
  // Copilot CLI reads the top-level field and Claude Code the nested one. Each ignores the other's.
  process.stdout.write(`${JSON.stringify({ additionalContext: context, hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: context } })}\n`);
});

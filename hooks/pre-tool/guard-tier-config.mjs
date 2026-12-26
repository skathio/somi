#!/usr/bin/env node
// PreToolUse on file writes: changing which model or effort a tier uses, or the quality gate's limits or
// linting, is the maintainer's call, because lowering either lowers what a change is held to. Asks and does not
// deny, and it reads like any other permission question. An edit cannot show whether a limit goes up or down, so every change to one asks.
// Nor does an edit always show which setting it is in: one that puts a folder in "project_config" need not say "lint". So an edit that names
// none of them asks as well, and only a write of the whole file, which shows them all, can go on without.

import { askPretool, readPayload, runHook, writeTargets } from '../lib/common.mjs';

const CONFIG = /(^|\/)(\.somi|somi)\/config\.json$/i;
const isWholeFile = (input) => typeof (input?.content ?? input?.file_text) === 'string';

runHook(() => {
  const payload = readPayload();
  const touchesConfig = writeTargets(payload).paths.some((t) => CONFIG.test(String(t).replaceAll('\\', '/')));
  if (!touchesConfig) return;
  const input = payload.tool_input ?? payload.toolArgs ?? {};
  const change = JSON.stringify(input);
  if (/tiers|ceiling|effort/.test(change)) askPretool(payload, 'This changes which models or efforts SoMi tiers use. Allow it?');
  else if (/quality|lint/.test(change)) askPretool(payload, 'This changes the limits or linting SoMi\'s quality gate holds code to. Allow it?');
  else if (!isWholeFile(input)) askPretool(payload, 'This edits SoMi\'s config and does not show which setting it is in: it may change models, limits or linting. Allow it?');
});

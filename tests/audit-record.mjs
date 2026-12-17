// The rule-by-rule audit of 2026-12-17: for each rule it decided, where the rule went. It supersedes the calibration records for those
// rules, so a test that checks a rule's place against a calibration record asks here first.
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './helpers.mjs';

export const AUDIT_RECORD = 'benchmarks/quality/records/audit-2026-12-17.md';
const PLACES = new Set(['fails', 'advice', 'removed', 'repo']);

/** Map from rule to { before, after } for each row of the audit's decisions table. */
export function auditDecisions() {
  const rows = fs.readFileSync(path.join(REPO, AUDIT_RECORD), 'utf8').split('\n').filter((l) => /^\| [a-z][a-z-]* \|/.test(l));
  return new Map(rows.map((l) => l.split('|').map((c) => c.trim())).filter((c) => PLACES.has(c[3])).map((c) => [c[1], { before: c[2], after: c[3] }]));
}

/** Whether the audit moved a rule away from what the calibration record decided: removed, to the repo report, or between fail and advice. */
export const auditMoved = (rule) => {
  const d = auditDecisions().get(rule);
  return Boolean(d) && d.after !== d.before;
};

/** Whether the audit removed a rule, so the gate no longer runs it in any mode or scope. */
export const auditRemoved = (rule) => auditDecisions().get(rule)?.after === 'removed';

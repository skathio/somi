// quality/limits.mjs: the gate's thresholds, calibrated on 12 well-kept JavaScript and TypeScript projects (benchmarks/quality/). The
// function limits are the common SonarSource and ESLint ones, which a few percent of those projects' functions exceed. Tests may run
// longer, and a copy has to be SonarQube's 100 tokens, about ten lines, because shorter repeated patterns were most of the false alarms.
// Python is held to the same limits: on 8 well-kept Python projects they fail about 8% of recent commits (the Python record in the
// same folder).
//
// The gate runs at two scopes. A commit is a small step, checked before it is made against the last commit. A pull request is the whole
// branch since it left the shared history. A function over a limit is over it at either scope, so every limit is shared except how much
// one change may add to a file: 25 in a commit, which is what the calibration measured, and 100 in a pull request, so a branch can add a
// new module. Either scope can override any limit under quality.commit or quality.pr.
//
// The user's global config may set any limit, and SoMi asks before an agent changes one. A project's config is cloned input, so it may
// only tighten: a looser value there is ignored and reported. A benchmark scores a whole draw as a pull request with the defaults alone,
// so its results stay comparable.

import { resolveLint } from './lint-settings.mjs';

// commit and pr gate a change. repo is a report on the whole codebase as it stands, for cleanups and refactors.
export const CHANGE_SCOPES = Object.freeze(['commit', 'pr']);
export const SCOPES = Object.freeze([...CHANGE_SCOPES, 'repo']);

export const DEFAULT_LIMITS = Object.freeze({
  // conditions is the most boolean and conditional operators in one expression of a function: Sonar's S1067 default.
  // A function fails from 6 parameters: every fire at 5 in the audit of 2026-12-17 was a signature the author could not change, such as
  // an interface's or an override's. A test's parameters are fixtures, parametrized cases or a theory's data, which no caller passes, so
  // a test has no params or options limit; nor a conditions limit, since its long conditions were a test's own checks, not its logic.
  function: Object.freeze({ cognitive: 15, depth: 4, lines: 60, params: 5, options: 6, conditions: 3 }),
  component: Object.freeze({ cognitive: 15, depth: 4, lines: 150, params: 4, options: 12, conditions: 3 }),
  test: Object.freeze({ cognitive: 8, depth: 3, lines: 150 }),
  growth: Object.freeze({ cognitive: 10, lines: 40 }),
  file: Object.freeze({ cognitive: 100, added_cognitive: 25, lines: 400, added_lines: 300 }),
  imports: Object.freeze({ fan_out: 15 }),
  // short_copies is how many places a six-line copy may reach before repeated-short-copy reports it.
  clones: Object.freeze({ tokens: 100, short_copies: 3 }),
  css: Object.freeze({ nesting: 3, compound: 3, ids: 0, important: 0 }),
  suppressions: Object.freeze({ added: 0 }),
  // What one change may do at once: names added to one module or class (export-growth), and product lines it may add with no test file
  // touched (no-test-change).
  change: Object.freeze({ exports_added: 5, untested_lines: 300 }),
  // The most of a comment above an added function that may only repeat the function's name, in percent (trivial-comment).
  comments: Object.freeze({ trivial_percent: 50 }),
  // The design guardrails in design.mjs, each at the value that fires on at most 5% of what it checks in the calibration projects.
  // inheritance_depth is the most ancestor classes of the repository's own a class may have: CA1501's and Sonar S110's 5.
  design: Object.freeze({ class_methods: 20, class_lines: 400, interface_members: 15, inheritance_depth: 5 }),
  // hot_percentile is the percentile of how often the project's files change that a file must reach to be a hotspot in the repo report
  // (history.mjs), so a lower value reports more: 90 is the research's hottest tenth (Tornhill).
  history: Object.freeze({ hot_percentile: 90 }),
});

// How long the gate may run before it counts as failed, in seconds. A large change on a slow machine needs longer than the default, so
// either file may set quality.timeout_seconds: the user's own either way, and a project's, which knows its own size, only to lengthen it.
// A gate that runs out of time is not a pass, so a cloned project cannot make the gate pass by shortening it, and may not make it fail
// every change that way either. The end-of-turn hook's own time, in
// hooks/hooks.json, is set above the maximum, so the host never cuts the gate off first.
export const QUALITY_TIMEOUT = Object.freeze({ default: 300, min: 10, max: 1800 });

// A user who wants a looser gate names a level in their own config, as quality.level, rather than tuning limits one by one. strict is
// the default and the calibrated one. standard loosens each limit by about a third; relaxed puts the function limits near what the
// 99th percentile of well-kept projects' functions reach. No level allows a new suppression or loosens the rules that are not limits,
// such as a debugger left behind or a swallowed error. A level only loosens, and a value set under quality still applies after it.
// The limits of the checks 5.5.0 added keep the research's value at strict, where their rates were measured
// (benchmarks/quality/records/calibration-2026-12.md); standard is a third looser, and relaxed is the median across the calibration
// projects of each one's 99th percentile, or standard where that is lower. hot_percentile follows the same rule: relaxed is the 99th
// itself.
export const LEVELS = Object.freeze(['strict', 'standard', 'relaxed']);
const LEVEL_LIMITS = Object.freeze({
  strict: {},
  standard: {
    function: { cognitive: 20, depth: 5, lines: 80, params: 6, options: 8, conditions: 4 },
    component: { cognitive: 20, depth: 5, lines: 200, params: 5, options: 16, conditions: 4 },
    test: { cognitive: 12, depth: 4, lines: 200 },
    growth: { cognitive: 15, lines: 60 },
    file: { cognitive: 150, added_cognitive: 40, lines: 600, added_lines: 450 },
    imports: { fan_out: 20 },
    clones: { tokens: 150, short_copies: 4 },
    css: { nesting: 4, compound: 4 },
    change: { exports_added: 7, untested_lines: 400 },
    comments: { trivial_percent: 67 },
    design: { class_methods: 27, class_lines: 530, interface_members: 20, inheritance_depth: 7 },
    history: { hot_percentile: 93 },
  },
  relaxed: {
    function: { cognitive: 30, depth: 6, lines: 120, params: 7, options: 10, conditions: 5 },
    component: { cognitive: 30, depth: 6, lines: 300, params: 6, options: 20, conditions: 5 },
    test: { cognitive: 16, depth: 5, lines: 300 },
    growth: { cognitive: 25, lines: 100 },
    file: { cognitive: 250, added_cognitive: 60, lines: 1000, added_lines: 600 },
    imports: { fan_out: 30 },
    clones: { tokens: 250, short_copies: 4 },
    css: { nesting: 5, compound: 5 },
    change: { exports_added: 7, untested_lines: 400 },
    comments: { trivial_percent: 67 },
    design: { class_methods: 40, class_lines: 800, interface_members: 30, inheritance_depth: 7 },
    history: { hot_percentile: 99 },
  },
});

const SCOPE_DEFAULTS = Object.freeze({ commit: {}, pr: { file: { added_cognitive: 100, added_lines: 1000 } }, repo: {} });

/** The limits at one scope and level, strict by default, as a fresh object. A level never tightens a scope's own default. */
export function limitsFor(scope = 'pr', level = 'strict') {
  if (!SCOPES.includes(scope)) throw new Error(`the quality scope is ${SCOPES.join(', ')}, not ${scope}`);
  const limits = Object.fromEntries(Object.entries(DEFAULT_LIMITS).map(([group, values]) => [group, { ...values }]));
  for (const [group, values] of Object.entries(SCOPE_DEFAULTS[scope])) Object.assign(limits[group], values);
  for (const [group, values] of Object.entries(LEVEL_LIMITS[level] ?? {})) {
    for (const [key, value] of Object.entries(values)) limits[group][key] = Math.max(limits[group][key], value);
  }
  return limits;
}

/**
 * { level, ignored }: strict, then the user's own quality.level, then a project's only where it is stricter, since a project's config
 * is cloned input.
 */
export function resolveLevel({ global = {}, project = {} } = {}) {
  const r = resolveSetting({ global, project }, {
    name: 'level', start: 'strict', valid: (v) => LEVELS.includes(v), invalid: `not one of ${LEVELS.join(', ')}`,
    projectMay: (v, now) => LEVELS.indexOf(v) <= LEVELS.indexOf(now), refused: (v, now) => `a project may only tighten the level, and ${v} is looser than ${now}`,
  });
  return { level: r.value, ignored: r.ignored };
}

// One quality setting from both files: the user's own sets it either way, and a project's only in the direction projectMay allows.
function resolveSetting({ global, project }, { name, start, valid, invalid, projectMay, refused }) {
  let value = start;
  const ignored = [];
  for (const [where, file] of [['global', global], ['project', project]]) {
    const v = file?.quality?.[name];
    if (v === undefined) continue;
    if (!valid(v)) ignored.push({ where, key: `quality.${name}`, reason: invalid });
    else if (where === 'project' && !projectMay(v, value)) ignored.push({ where, key: `quality.${name}`, reason: refused(v, value) });
    else value = v;
  }
  return { value, ignored };
}

const valid = (v) => Number.isInteger(v) && v >= 0 && v <= 100000;
const NOT_A_LIMIT = 'not a quality limit';
const NOT_A_NUMBER = 'not a whole number from 0 to 100000';

// The limits of the rules the audit of 2026-12-17 removed (benchmarks/quality/records/audit-2026-12-17.md), and the test limits it
// stopped counting, by group; null is a group that went whole. A config written before then may still set one, and it is passed over without a word, since it names nothing the
// gate still checks and the user did nothing wrong in setting it.
const REMOVED_LIMITS = Object.freeze({
  file: ['functions'],
  test: ['params', 'options', 'conditions'],
  change: ['package_files', 'test_ratio', 'test_files_added'],
  names: null,
  design: ['type_tests', 'class_groups', 'surface_unused_percent'],
  history: ['co_change_support', 'co_change_confidence_percent'],
});
const removedLimit = (group, key) => Object.hasOwn(REMOVED_LIMITS, group) && (REMOVED_LIMITS[group] === null || (key !== undefined && REMOVED_LIMITS[group].includes(key)));

// One value from one file. The user's own file may set it either way. A project's may only lower it, since lower is stricter for
// every limit here.
function apply(limits, ignored, { where, prefix, group, key, value }) {
  const name = `${prefix}.${group}.${key}`;
  if (removedLimit(group, key)) return null;
  if (!Object.hasOwn(DEFAULT_LIMITS[group], key)) return ignored.push({ where, key: name, reason: NOT_A_LIMIT });
  if (!valid(value)) return ignored.push({ where, key: name, reason: NOT_A_NUMBER });
  if (where === 'project' && value > limits[group][key]) return ignored.push({ where, key: name, reason: `a project may only tighten a limit, and ${value} is looser than ${limits[group][key]}` });
  limits[group][key] = value;
  return null;
}

function applyLayer(limits, ignored, { where, prefix, layer }) {
  for (const [group, values] of Object.entries(layer ?? {})) {
    if (prefix === 'quality' && (SCOPES.includes(group) || ['timeout_seconds', 'level', 'lint', FORBID_KEY].includes(group))) continue;
    if (removedLimit(group)) continue;
    // Own keys only: a name such as constructor or __proto__ would otherwise reach Object and its prototype.
    if (!Object.hasOwn(DEFAULT_LIMITS, group)) { ignored.push({ where, key: `${prefix}.${group}`, reason: NOT_A_LIMIT }); continue; }
    for (const [key, value] of Object.entries(values ?? {})) apply(limits, ignored, { where, prefix, group, key, value });
  }
}

/**
 * { limits, level, ignored } at one scope: the scope's defaults at the chosen level, then the global file's shared quality and its quality.<scope>, then the
 * project file's, in that order. ignored also holds what either file sets for the timeout and for linting that does not apply.
 */
export function resolveLimits({ global = {}, project = {}, scope = 'pr' } = {}) {
  const chosen = resolveLevel({ global, project });
  const limits = limitsFor(scope, chosen.level);
  const ignored = [...chosen.ignored];
  for (const [where, file] of [['global', global], ['project', project]]) {
    applyLayer(limits, ignored, { where, prefix: 'quality', layer: file?.quality });
    applyLayer(limits, ignored, { where, prefix: `quality.${scope}`, layer: file?.quality?.[scope] });
  }
  return { limits, level: chosen.level, ignored: [...ignored, ...resolveTimeout({ global, project }).ignored, ...resolveLint({ global, project }).ignored] };
}

// Folders that must not import others, as quality.forbid_imports: [{ "from": "src/ui/", "to": "src/db/" }]. Each rule only adds a
// restriction, so both the user's file and a project's may set them, and the gate holds a change to all of them.
const FORBID_KEY = 'forbid_imports';
const MAX_FORBID = 100;
const prefix = (v) => typeof v === 'string' && v.length > 0 && v.length <= 200;

/** { forbid: [{ from, to }], ignored } from both files. */
export function resolveForbidden({ global = {}, project = {} } = {}) {
  const forbid = [];
  const ignored = [];
  for (const [where, file] of [['global', global], ['project', project]]) {
    const rules = file?.quality?.[FORBID_KEY];
    if (rules === undefined) continue;
    if (!Array.isArray(rules) || rules.length > MAX_FORBID) { ignored.push({ where, key: `quality.${FORBID_KEY}`, reason: `not a list of at most ${MAX_FORBID} { from, to } folder rules` }); continue; }
    for (const r of rules) {
      if (prefix(r?.from) && prefix(r?.to)) forbid.push({ from: r.from, to: r.to });
      else ignored.push({ where, key: `quality.${FORBID_KEY}`, reason: 'a rule needs from and to, each a path prefix' });
    }
  }
  return { forbid, ignored };
}

const timeoutValid = (v) => Number.isInteger(v) && v >= QUALITY_TIMEOUT.min && v <= QUALITY_TIMEOUT.max;

/** { seconds, ignored }: the default, then the global file's quality.timeout_seconds, then the project's if it is longer. */
export function resolveTimeout({ global = {}, project = {} } = {}) {
  const r = resolveSetting({ global, project }, {
    name: 'timeout_seconds', start: QUALITY_TIMEOUT.default, valid: timeoutValid, invalid: `not a whole number of seconds from ${QUALITY_TIMEOUT.min} to ${QUALITY_TIMEOUT.max}`,
    projectMay: (v, now) => v >= now, refused: (v, now) => `a project may only lengthen the time, and ${v} is shorter than ${now}`,
  });
  return { seconds: r.value, ignored: r.ignored };
}

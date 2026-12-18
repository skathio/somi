// What each gate check checks, counted: its unit, as the candidates' and follow-ups' calibration plans name it, so a calibration can
// give the share of those units a check flags and not only the share of files. A unit is a range of lines in one file, and a finding
// flags the smallest unit its line is in. A finding in no unit is counted as a unit of its own, flagged, so a unit this file counts too
// narrowly can only raise a share. Where a plan's unit needs the rest of the repository to tell (an override of a repository method, a
// parameter typed by a repository interface), the unit here is the wider one that one tree shows, named as it is counted. The kinds of
// unit are in unit-kinds.mjs and unit-types.mjs.
import { filesAt } from '../../scripts/lib/git-tree.mjs';
import { isTest, withTree } from '../../scripts/lib/quality/gate.mjs';
import { endOf, lineOf } from '../../scripts/lib/quality/nodes.mjs';
import { languageOf } from '../../scripts/lib/quality/parse.mjs';
import { NODE_KINDS } from './unit-kinds.mjs';
import { TYPE_KINDS } from './unit-types.mjs';

/** Each kind of unit: (tree, language) to its nodes or its [first line, last line] ranges in one file. */
export const KINDS = Object.freeze({ ...NODE_KINDS, ...TYPE_KINDS });

const TEST = 'test';
const TS = 'ts';
const JS = 'js';
/**
 * Each check's unit: its kind, and the files it is counted in when those are not every product file (test files, TypeScript product
 * files, or JavaScript product files that are not TypeScript). A check with no entry is counted per file at HEAD, or has nothing to
 * flag at HEAD because its unit is a commit.
 */
export const UNITS = Object.freeze({
  'commented-out-code': { kind: 'comment block' }, 'todo-added': { kind: 'comment block' }, 'empty-function': { kind: 'named function' },
  'unreachable-code': { kind: 'block with a jump' }, 'identical-branches': { kind: 'branch chain' }, 'identical-functions': { kind: 'function of 3 lines or more' },
  'throw-literal': { kind: 'throw or raise' }, 'broad-catch': { kind: 'catch clause' }, 'rethrow-loses-stack': { kind: 'catch clause that names its exception' },
  'lost-cause': { kind: 'throw or raise in a handler' }, 'mutable-default': { kind: 'function with a default parameter' }, 'unused-private-member': { kind: 'private member' },
  'explicit-any': { kind: 'function', files: TS }, 'non-null-assertion': { kind: 'function', files: TS }, 'condition-complexity': { kind: 'function' },
  'nested-ternary': { kind: 'conditional expression' }, 'magic-number': { kind: 'number in a function' }, 'trivial-assertion': { kind: 'assertion', files: TEST },
  'async-void': { kind: 'function' }, 'inheritance-depth': { kind: 'class with a base class' }, 'trivial-comment': { kind: 'function with a comment above it' },
  'css-duplicate-property': { kind: 'rule set' }, 'css-duplicate-selector': { kind: 'rule set' }, 'css-empty-block': { kind: 'rule set' }, 'css-shorthand-override': { kind: 'rule set' },
  'degenerate-override': { kind: 'method that can override' }, 'override-arity': { kind: 'method that can override', files: JS }, 'concrete-override': { kind: 'method that can override', files: TS },
  'speculative-interface': { kind: 'interface or abstract class' }, 'repeated-type-switch': { kind: 'function' }, 'unused-interface-surface': { kind: 'function', files: TS },
  'class-cohesion': { kind: 'class' }, 'flag-argument': { kind: 'function' }, 'base-names-derived': { kind: 'base class with a subclass in its file' },
  'double-negative': { kind: 'if statement' }, 'scoped-short-name': { kind: 'declared variable' }, 'numbered-sibling-name': { kind: 'declared variable' },
  'query-name-writes': { kind: 'query-named function' }, 'bare-error': { kind: 'throw or raise' }, 'null-collection': { kind: 'function with two or more returns' },
  'single-use-indirection': { kind: 'function' },
  // The checks 5.5.0 took into another language, under the rule they widen.
  'unused-import': { kind: 'imported name' }, 'unused-binding': { kind: 'local variable' }, 'skipped-test': { kind: 'test function', files: TEST },
  'test-without-assertion': { kind: 'test function', files: TEST }, 'rethrow-catch': { kind: 'catch clause' }, 'log-only-catch': { kind: 'catch clause' },
  console: { kind: 'call' }, suppression: { kind: 'suppression' }, 'class-methods': { kind: 'class' }, 'class-lines': { kind: 'class' },
  'interface-members': { kind: 'interface' }, 'type-switch': { kind: 'function' },
  'disguised-condition': { kind: 'call' }, 'single-item-chain': { kind: 'call' },
});

const SCRIPT = new Set(['javascript', 'typescript', 'tsx']);
// Whether a check that reads only TypeScript, or only plain JavaScript, reads a product file of a language. Other languages have no
// such split.
const readsLanguage = (files, language) => !files || !SCRIPT.has(language) || (language === 'javascript') === (files === JS);

/**
 * Whether a check's units are counted in a file: { language, test }. A stylesheet holds rule sets and nothing else does, and the gate
 * reads every stylesheet alike. A test check is counted in test files and every other check in product files.
 */
export function countedIn(rule, { language, test }) {
  const { kind, files } = UNITS[rule] ?? {};
  if (language === 'css' || kind === 'rule set') return language === 'css' && kind === 'rule set';
  return files === TEST ? test : !test && readsLanguage(files, language);
}

/** One file's units of a kind, as [first line, last line] ranges. */
export function unitsIn(kind, tree, language) {
  return KINDS[kind](tree, language).map((u) => (Array.isArray(u) ? u : [lineOf(u), endOf(u)]));
}

// The smallest range a line is in, as its index, or -1.
function smallestAround(ranges, line) {
  let best = -1;
  ranges.forEach(([a, b], i) => { if (a <= line && line <= b && (best < 0 || b - a < ranges[best][1] - ranges[best][0])) best = i; });
  return best;
}

/** { of, flagged }: how many units a file has and how many of them hold a finding, given the lines of the findings. */
export function unitShare(ranges, lines) {
  const hit = new Set();
  let loose = 0;
  for (const line of new Set(lines)) {
    const at = smallestAround(ranges, line);
    if (at < 0) loose += 1; else hit.add(at);
  }
  return { of: ranges.length + loose, flagged: hit.size + loose };
}

// The checks counted per file at HEAD, where the plan's unit is a module or a file, or a commit that a tree added at once cannot show.
const PER_FILE = new Set(['hotspot', 'co-change', 'cycle', 'env-read', 'module-state', 'sleep-in-test', 'export-growth', 'repeated-short-copy', 'uncovered-added-lines']);
// The checks that compare a change with what was there before. A whole tree added at once gives them nothing, so their unit is a commit.
const PER_COMMIT = new Set(['interface-widened', 'contract-changed', 'shared-code-changed', 'io-import-added', 'no-test-change', 'dependency-spread', 'cycle-grown']);

/** The unit a check is counted in: a kind of KINDS, 'file', 'commit', or null for a rule this file does not know. */
export function unitOf(rule) {
  if (UNITS[rule]) return UNITS[rule].kind;
  if (PER_FILE.has(rule)) return 'file';
  return PER_COMMIT.has(rule) ? 'commit' : null;
}

// Adds one parsed file's units to the tally, for each check counted in it. A kind of unit is read from the tree once. A file nested
// too deeply to walk adds nothing.
function addUnits(out, { rules, lines, file, parsed }) {
  const ranges = new Map();
  try {
    for (const rule of rules) {
      const { kind } = UNITS[rule];
      if (!ranges.has(kind)) ranges.set(kind, unitsIn(kind, parsed.tree, parsed.language));
      const share = unitShare(ranges.get(kind), lines.get(`${rule}\0${file}`) ?? []);
      out[rule].of += share.of;
      out[rule].flagged += share.flagged;
    }
  } catch (e) { if (!(e instanceof RangeError)) throw e; }
}

/**
 * What each check flags at a revision of what it checks: { rule: { kind, of, flagged } } over `files`, given the gate's findings on
 * them.
 */
export async function unitsAtHead({ root, head, files, findings }) {
  const lines = new Map([...Map.groupBy(findings, (f) => `${f.rule}\0${f.file}`)].map(([key, list]) => [key, list.map((f) => f.line)]));
  const out = Object.fromEntries(Object.entries(UNITS).map(([rule, u]) => [rule, { kind: u.kind, of: 0, flagged: 0 }]));
  const texts = filesAt(root, head, files);
  for (const file of files.filter((f) => texts.has(f))) {
    const facts = { language: languageOf(file), test: isTest(file) };
    const rules = Object.keys(UNITS).filter((rule) => countedIn(rule, facts));
    await withTree(file, texts.get(file), (parsed) => parsed?.tree && addUnits(out, { rules, lines, file, parsed }));
  }
  return out;
}

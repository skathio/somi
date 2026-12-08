// What the planted cases of planted-js.mjs, planted-py.mjs and planted-cs.mjs are built from. They measure the 5.5.0 follow-up checks,
// and the class cohesion and flag argument checks 5.4.0 left out: for each check, one small case of what it is for, in each language it
// applies to, as the follow-up record's calibration plans ask (records/follow-ups-2026-12.md, "Catch rate"). Each case is
// { rule, apply(t), setup?(t), forbid?() }: setup writes what has to be there before the change and commits it, apply makes the change,
// and forbid gives the folder rules the change is checked against. Either returns false where the target cannot hold the case, such as
// a TypeScript case in a JavaScript file. Every planted name starts with somiInjected, somi_injected or SomiInjected, so it cannot meet
// one of the project's own. t is the target inject.mjs makes with toolsFor.
import fs from 'node:fs';
import path from 'node:path';
import { readHistory } from '../../scripts/lib/quality/history.mjs';
import { DEFAULT_LIMITS } from '../../scripts/lib/quality/limits.mjs';

// The members of an interface a function then uses one of, for unused-interface-surface.
export const FIELDS = ['host', 'port', 'user', 'secret', 'timeout', 'retries', 'tls', 'region', 'zone', 'label'];

export const times = (n, make) => Array.from({ length: n }, (_, i) => make(i));

/** A case that appends `text` to the target, where `when` allows it. */
export const add = (text, when = () => true) => (t) => { if (!when(t)) return false; t.append(t.file, text); return true; };

// Writes each { name: text } of `files`, a name beside the target unless `root` puts it at the repository's root.
function writeAll(t, files, root) {
  for (const [name, text] of Object.entries(files)) t.write(root ? name : t.near(name), text);
  return true;
}

/** A case that writes new files, from files(t), beside the target or at the root. */
export const fresh = (rule, files, { root = false, when = () => true } = {}) => ({ rule, apply: (t) => when(t) && writeAll(t, files(t), root) });

/**
 * A case in two steps: setup writes before(t) and commits it, and the change writes after(t), each beside the target or at the root.
 * forbid, when given, is the folder rules the change is checked against.
 */
export function twoStep(rule, { before, after, root = false, when = () => true, forbid = null }) {
  return {
    rule,
    forbid: () => forbid ?? [],
    setup: (t) => { if (!when(t)) return false; writeAll(t, before(t), root); t.commit(rule); return true; },
    apply: (t) => writeAll(t, after(t), root),
  };
}

// A module named after a config, a settings file or an entry point may read the environment, so env-read is planted elsewhere.
const ENTRY = /(^|\/)(config|settings|env|index|main|__main__|cli|server)[^/]*$/i;
export const notEntry = (t) => !ENTRY.test(t.file);

/** co-change: two new files changed together in three commits, then a change to one of them alone. */
export function coChange(ext, body) {
  const files = [`somiInjectedPairA${ext}`, `somiInjectedPairB${ext}`];
  return {
    rule: 'co-change',
    setup: (t) => {
      for (const round of times(3, (i) => i)) { for (const f of files) t.write(t.near(f), body(round)); t.commit(`together ${round}`); }
      return true;
    },
    apply: (t) => writeAll(t, { [files[0]]: body(9) }, false),
  };
}

// How many more revisions `name` needs to be hot in the history at HEAD, or null when there is no history to read. The commits that
// add revisions move the oldest ones out of the window, so the edge moves too and is read again after each round.
function revisionsShort(t, name) {
  const history = readHistory(t.dir, t.head());
  if (history.skipped) return null;
  const counts = [...history.revisions.values()].sort((a, b) => b - a);
  const top = Math.ceil((counts.length * (100 - DEFAULT_LIMITS.history.hot_percentile)) / 100);
  return Math.max(2, counts[Math.max(0, top - 1)] ?? 2) - (history.revisions.get(name) ?? 0);
}

// Past this many commits a planted hotspot is given up on.
const MAX_HOT_COMMITS = 400;

/** hotspot: a new file over the file complexity limit, committed as often as the hottest files change, which the change adds to. */
export function hotspot(ext, nested, wrap = (x) => x) {
  const name = `somiInjectedHot${ext}`;
  const body = (n, tail = '') => `${wrap(times(n, nested).join('\n'))}\n${tail}\n`;
  return {
    rule: 'hotspot',
    setup: (t) => {
      let round = 0;
      for (let short = revisionsShort(t, t.near(name)); short > 0 && round < MAX_HOT_COMMITS; short = revisionsShort(t, t.near(name))) {
        for (let i = 0; i < short; i += 1) { round += 1; t.write(t.near(name), body(12, ' '.repeat(round))); t.commit(`hot ${round}`); }
      }
      return round > 0 && round < MAX_HOT_COMMITS;
    },
    apply: (t) => writeAll(t, { [name]: body(13) }, false),
  };
}

/** uncovered-added-lines: code added to the target, and a coverage report written after it that marks those lines as never run. */
export const uncovered = (body) => ({
  rule: 'uncovered-added-lines',
  apply: (t) => {
    const before = t.read(t.file).split('\n').length;
    t.append(t.file, body);
    const after = t.read(t.file).split('\n').length;
    t.write('lcov.info', `SF:${t.file}\n${times(after - before, (i) => `DA:${before + i + 1},0`).join('\n')}\nend_of_record\n`, { later: true });
    return true;
  },
});

/** What a case may do to the clone in `dir` for the target `file`: read, write and append to files, and commit. git runs in the clone. */
export function toolsFor(dir, git, file) {
  const at = (rel) => path.join(dir, rel);
  return {
    near: (name) => path.posix.join(path.posix.dirname(file), name),
    read: (rel) => fs.readFileSync(at(rel), 'utf8'),
    append: (rel, text) => fs.appendFileSync(at(rel), `\n${text}`),
    // later: the file's time is set ahead, so a coverage report reads as made after the code it covers.
    write: (rel, text, { later = false } = {}) => {
      fs.mkdirSync(path.dirname(at(rel)), { recursive: true });
      fs.writeFileSync(at(rel), text);
      if (later) { const ahead = new Date(Date.now() + 5000); fs.utimesSync(at(rel), ahead, ahead); }
    },
    commit: (message) => { git('add', '-A'); git('commit', '-q', '--no-verify', '-m', message); },
    head: () => git('rev-parse', 'HEAD'),
  };
}

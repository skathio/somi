// What the planted cases of planted-js.mjs, planted-py.mjs and planted-cs.mjs are built from. They measure the 5.5.0 follow-up checks
// the gate still runs after the audit of 2026-12-17: for each check, one small case of what it is for, in each language it applies
// to, as the follow-up record's calibration plans ask (records/follow-ups-2026-12.md, "Catch rate"). Each case is
// { rule, apply(t), setup?(t), forbid?() }: setup writes what has to be there before the change and commits it, apply makes the change,
// and forbid gives the folder rules the change is checked against. Either returns false where the target cannot hold the case, such as
// a TypeScript case in a JavaScript file. Every planted name starts with somiInjected, somi_injected or SomiInjected, so it cannot meet
// one of the project's own. t is the target inject.mjs makes with toolsFor.
import fs from 'node:fs';
import path from 'node:path';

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
  };
}

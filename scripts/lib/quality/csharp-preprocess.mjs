// quality/csharp-preprocess.mjs: one build of a C# file, for the parser. The C# grammar cannot follow an #if that splits a declaration or an
// expression, such as an `out` kept under #if in a type parameter list or a call chosen by #if inside a return statement, and Newtonsoft.Json
// has 37 such files among its 243. parse.mjs tries this only when the file as written has errors: each #if, #elif, #else and #endif line
// is blanked, the first branch of every conditional is kept and every other branch is blanked. Blanking writes a space for each character
// and keeps each line break, so every line and column stays where it was. The lines of the branches left out are returned, so the gate
// treats them as lines the parser could not follow: a change to one of them is still unanalyzed, as the whole file was before.

const DIRECTIVE = /^[ \t]*#[ \t]*(if|elif|else|endif)\b/;

const blank = (line) => line.replace(/[^\r]/g, ' ');

/** { text, dropped } for a C# file's text: the text of its first branches, and [first, last] line ranges of the branches left out. */
export function firstBranches(text) {
  const lines = text.split('\n');
  // One entry per open #if: whether its current branch is kept. Only the first branch is, so an #elif or #else ends keeping.
  const open = [];
  const kept = () => open.every((keep) => keep);
  const dropped = [];
  const out = lines.map((line, i) => {
    const directive = DIRECTIVE.exec(line)?.[1];
    if (directive === 'if') open.push(true);
    else if ((directive === 'elif' || directive === 'else') && open.length > 0) open[open.length - 1] = false;
    else if (directive === 'endif') open.pop();
    if (directive) return blank(line);
    if (kept()) return line;
    const last = dropped.at(-1);
    if (last && last[1] === i) last[1] = i + 1;
    else dropped.push([i + 1, i + 1]);
    return blank(line);
  });
  return { text: out.join('\n'), dropped };
}

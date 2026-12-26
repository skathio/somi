// quality/lint-files.mjs: what the linters share: one report over many files, where a file a linter cannot
// follow is named rather than ending the run.

/** The first line of an error, or of whatever else was thrown. */
export const firstLine = (e) => String(e?.message ?? e).trim().split('\n')[0];

/**
 * { findings, unreadable } over `files`. lintOne(file, text) gives a file's findings, each { line, rule, severity, message }, or
 * { fatal: { line, message } } when the linter could not read it. Code nested too deeply for the linter's own walk is unreadable as a
 * whole, so its line is null, and recover() is called before the next file. Any other error ends the run, and names its file.
 */
export function lintEach(title, files, lintOne, recover = () => {}) {
  const report = { findings: [], unreadable: [] };
  for (const { file, text } of files) {
    try {
      const { findings = [], fatal } = lintOne(file, text);
      report.findings.push(...findings.map((f) => ({ file, ...f })));
      if (fatal) report.unreadable.push({ file, line: fatal.line, reason: `${title} could not read line ${fatal.line}: ${firstLine(fatal)}` });
    } catch (e) {
      if (!(e instanceof RangeError)) throw new Error(`${firstLine(e)}, in ${file}`, { cause: e });
      report.unreadable.push({ file, line: null, reason: `nested too deeply for ${title}` });
      recover();
    }
  }
  return report;
}

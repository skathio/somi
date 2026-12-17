// quality/programs.mjs: whether a file is a program rather than library code, for console: a program's output is what it is for. The
// audit of 2026-12-17 found every console fire in a GitHub Action, a command-line tool or a build script. A file is a program when it
// sits under bin/, scripts/, tools/ or .github/, starts with a shebang, reads its command line (process.argv), or runs as a script
// (Python's `if __name__ == "__main__"`).

const PROGRAM_PATH = /(^|\/)(bin|scripts|tools|\.github)\//;
const ENTRY = /\bprocess\.argv\b|\bif\s+__name__\s*==\s*['"]__main__['"]/;

/** Whether `file`, whose text is `text`, is a program. */
export const isProgram = (file, text) => PROGRAM_PATH.test(file) || text.startsWith('#!') || ENTRY.test(text);

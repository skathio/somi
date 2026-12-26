// quality/ruff-globs.mjs: the globs of a Ruff config, by which it names the files it excludes or ignores a rule for: * crosses folders, and
// {a,b} is either.

import path from 'node:path';

const GLOB_PART = /\*\*\/|\*+|\?|\[[!^]?[^\]]+\]|[{},]|[^\w\s]/g;
const GLOB = { '**/': '(?:.*/)?', '?': '.', '{': '(?:', '}': ')' };
function globPart(part, choices) {
  if (Object.hasOwn(GLOB, part) && (choices || !'{}'.includes(part))) return GLOB[part];
  if (part.startsWith('*')) return '.*';
  if (part === ',' && choices) return '|';
  return part.length > 1 ? part.replace(/^\[!/, '[^') : `\\${part}`;
}
/** Whether a glob matches a file's path from the config's folder, or its name alone. */
export function matches(glob, file) {
  const choices = /\{.*\}/.test(glob);
  const pattern = new RegExp(`^${glob.replace(/^\.\//, '').replace(/\/$/, '').replace(GLOB_PART, (part) => globPart(part, choices))}$`, 's');
  return pattern.test(file) || pattern.test(path.posix.basename(file));
}
/** The same, where a glob that starts with ! matches every other file. */
export const matchesOrNot = (glob, file) => (glob.startsWith('!') ? !matches(glob.slice(1), file) : matches(glob, file));

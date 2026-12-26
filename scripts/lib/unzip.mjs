// unzip.mjs: reads files out of a zip archive whose bytes are already trusted, by a hash. It covers what a Python package holds: files
// stored or deflated, with their sizes in the archive's directory at its end. It checks no name, so the caller says which it wants.

import { inflateRawSync } from 'node:zlib';

const END = Buffer.from('PK\x05\x06');
const DEFLATED = 8;

/** [{ name, bytes }] for each file in `archive`, a Buffer, whose name matches `wanted`. */
export function unzip(archive, wanted) {
  const end = archive.lastIndexOf(END);
  if (end === -1) throw new Error('it is not a zip archive');
  const files = [];
  let at = archive.readUInt32LE(end + 16);
  for (let left = archive.readUInt16LE(end + 10); left > 0; left -= 1) {
    const nameEnd = at + 46 + archive.readUInt16LE(at + 28);
    const name = archive.toString('utf8', at + 46, nameEnd);
    if (wanted.test(name) && !name.endsWith('/')) files.push({ name, bytes: contentOf(archive, at) });
    at = nameEnd + archive.readUInt16LE(at + 30) + archive.readUInt16LE(at + 32);
  }
  return files;
}

// `entry` is where the file's record starts in the directory. The file's own header comes before its content, and has lengths of its own.
function contentOf(archive, entry) {
  const header = archive.readUInt32LE(entry + 42);
  const start = header + 30 + archive.readUInt16LE(header + 26) + archive.readUInt16LE(header + 28);
  const packed = archive.subarray(start, start + archive.readUInt32LE(entry + 20));
  return archive.readUInt16LE(entry + 10) === DEFLATED ? inflateRawSync(packed) : packed;
}

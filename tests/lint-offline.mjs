// Loaded into a `somi` process with NODE_OPTIONS=--import, in place of the network: each request is logged to PLANTED_LOG and answered
// as PLANTED_NETWORK says, so an install can be made to fail in each way with nothing downloaded. PLANTED_PLATFORM stands in for the
// machine's own platform and architecture.
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import { Readable } from 'node:stream';

const { PLANTED_NETWORK, PLANTED_LOG, PLANTED_PLATFORM } = process.env;
const BODY = Buffer.from('planted bytes that are not the pinned archive');
const urlOf = (target) => String(target?.href ?? target?.url ?? (typeof target === 'string' ? target : `${target?.protocol ?? 'https:'}//${target?.hostname ?? target?.host}${target?.path ?? ''}`));
const seen = (target) => fs.appendFileSync(PLANTED_LOG, `${urlOf(target)}\n`);
const status = PLANTED_NETWORK === 'missing' ? 404 : 200;
const refused = () => Object.assign(new Error('planted network failure'), { code: 'ECONNREFUSED' });

globalThis.fetch = async (target) => {
  seen(target);
  if (PLANTED_NETWORK === 'down') throw Object.assign(new TypeError('fetch failed'), { cause: refused() });
  return new Response(status === 200 ? BODY : 'not found', { status });
};
function request(target, options, callback) {
  seen(target);
  const answer = typeof options === 'function' ? options : callback;
  const req = Object.assign(new EventEmitter(), { end: () => req, write: () => true, destroy: () => req, setTimeout: () => req, abort: () => req });
  setImmediate(() => {
    if (PLANTED_NETWORK === 'down') { req.emit('error', refused()); return; }
    const res = Object.assign(Readable.from([status === 200 ? BODY : Buffer.from('not found')]), { statusCode: status, headers: {} });
    answer?.(res);
    req.emit('response', res);
  });
  return req;
}
for (const module of [http, https]) Object.assign(module, { get: request, request });
if (PLANTED_PLATFORM) {
  const [platform, arch] = PLANTED_PLATFORM.split('-');
  Object.defineProperty(process, 'platform', { value: platform });
  Object.defineProperty(process, 'arch', { value: arch });
  Object.assign(os, { platform: () => platform, arch: () => arch });
}
syncBuiltinESMExports();

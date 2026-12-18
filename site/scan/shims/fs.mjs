// Browser stand-in for node:fs and node:fs/promises, for the Cleat scan page.
// Serves the files the person pasted or picked, from memory. Nothing is
// uploaded: they never leave the page.
const files = new Map(); // absolute path -> Bytes
const dirs = new Set(['/']);

// Just enough of Node's Buffer for the scanner's file walk.
export class Bytes extends Uint8Array {
  toString(encoding) {
    if (encoding === 'latin1' || encoding === 'binary') {
      let s = '';
      for (let i = 0; i < this.length; i += 8192) s += String.fromCharCode(...this.subarray(i, i + 8192));
      return s;
    }
    if (encoding && encoding !== 'utf8' && encoding !== 'utf-8') throw new Error(`${encoding} is not supported here`);
    return new TextDecoder('utf-8').decode(this);
  }
  readUInt32BE(o = 0) {
    return ((this[o] << 24) >>> 0) + (this[o + 1] << 16) + (this[o + 2] << 8) + this[o + 3];
  }
  static alloc(n) { return new Bytes(n); }
  static from(src, encoding) {
    if (typeof src === 'string') {
      if (encoding === 'base64' || encoding === 'base64url') return decodeBase64(src);
      return new Bytes(new TextEncoder().encode(src));
    }
    const out = new Bytes(src.length);
    out.set(src);
    return out;
  }
}

// Node's lenient base64 decoding: standard and URL-safe letters, anything
// else skipped, stops at the first "=". Checked against Node in the tests.
const B64 = new Int16Array(128).fill(-1);
[...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].forEach((c, i) => { B64[c.charCodeAt(0)] = i; });
B64['-'.charCodeAt(0)] = 62;
B64['_'.charCodeAt(0)] = 63;
function decodeBase64(s) {
  const out = [];
  let acc = 0;
  let bits = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 61) break;
    const v = c < 128 ? B64[c] : -1;
    if (v < 0) continue;
    acc = ((acc << 6) | v) & 0xffffff;
    bits += 6;
    if (bits >= 8) { bits -= 8; out.push((acc >> bits) & 0xff); }
  }
  return Bytes.from(out);
}

export function mount(root, entries) {
  files.clear(); dirs.clear(); dirs.add('/');
  for (const { path, bytes } of entries) {
    const full = `${root}/${path}`.replace(/\/+/g, '/');
    const parts = full.split('/').filter(Boolean);
    for (let i = 1; i < parts.length; i++) dirs.add('/' + parts.slice(0, i).join('/'));
    files.set(full, Bytes.from(bytes));  // a copy, as a Bytes
  }
}

const strip = (p) => (p.length > 1 ? p.replace(/\/+$/, '') : p);
const notFound = (p) => Object.assign(new Error(`ENOENT: ${p}`), { code: 'ENOENT' });
const dirent = (name, isDir) => ({
  name,
  isFile: () => !isDir,
  isDirectory: () => isDir,
  isSymbolicLink: () => false,
});

export async function readdir(dir, opts = {}) {
  const d = strip(dir);
  if (!dirs.has(d)) throw notFound(d);
  const prefix = d === '/' ? '/' : d + '/';
  const names = new Map();
  for (const p of [...files.keys(), ...dirs]) {
    if (!p.startsWith(prefix) || p === d) continue;
    const rest = p.slice(prefix.length);
    if (!rest) continue;
    const name = rest.split('/')[0];
    names.set(name, rest.includes('/') || dirs.has(prefix + name));
  }
  const list = [...names].map(([name, isDir]) => dirent(name, isDir));
  return opts.withFileTypes ? list : list.map((e) => e.name);
}
export async function lstat(p) {
  const f = files.get(strip(p));
  if (f) return { size: f.length, isFile: () => true, isDirectory: () => false, isSymbolicLink: () => false };
  if (dirs.has(strip(p))) return { size: 0, isFile: () => false, isDirectory: () => true, isSymbolicLink: () => false };
  throw notFound(p);
}
export const stat = lstat;
export async function readFile(p, encoding) {
  const f = files.get(strip(p));
  if (!f) throw notFound(p);
  return encoding ? f.toString(encoding) : f;
}
export async function readlink(p) { throw notFound(p); }
export async function open(p) {
  const f = files.get(strip(p));
  if (!f) throw notFound(p);
  return {
    async read(buf, off, len, pos) {
      const chunk = f.subarray(pos, pos + len);
      buf.set(chunk, off);
      return { bytesRead: chunk.length };
    },
    async close() {},
  };
}
export function createReadStream(p) {
  const handlers = {};
  const stream = { on(ev, fn) { handlers[ev] = fn; return stream; } };
  setTimeout(() => {
    const f = files.get(strip(p));
    if (!f) return handlers.error?.(notFound(p));
    for (let i = 0; i < f.length; i += 1 << 20) handlers.data?.(f.subarray(i, i + (1 << 20)));
    handlers.end?.();
  }, 0);
  return stream;
}
const refuse = async () => { throw new Error('The browser scan does not write files.'); };
export const writeFile = refuse;
export const mkdir = refuse;
export const promises = { readdir, lstat, stat, readFile, readlink, open, writeFile, mkdir };
export default { createReadStream, promises };

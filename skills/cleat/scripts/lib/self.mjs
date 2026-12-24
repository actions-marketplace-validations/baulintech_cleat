// Recognise an unmodified copy of Cleat itself.
//
// Cleat's own rule files contain the patterns it looks for, so a scan of its
// own folder reports high risk. When Cleat is installed in a project's skills
// folder and CI scans that folder, the first run would fail on Cleat itself.
//
// A copy is recognised only by content, never by name: anyone can call a
// skill "cleat". The folder's files must be byte-for-byte the same as the
// running copy, or the same as a published release (RELEASE_HASHES). Any
// added, removed or edited file, or any symlink, means it is scanned and
// judged like every other skill.
import { readdir, readFile, lstat } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { VERSION } from './util.mjs';

// Content hash of the skills/cleat folder of each published release, made with
// folderHash below from the release tag. CI (qa/check-release-hashes.mjs)
// fails until every earlier release is listed here (see qa/self-recognition.md).
export const RELEASE_HASHES = Object.freeze({
  'd283b205e937a072746828d5f7517dc430d678547beea6084f80698d05aaf911': '0.1.1',
  'd8ef6b7388c7007f59dbaf50561f27c07cbb73d4791c9cde730fce99b4f3148a': '0.1.3',
  'dbe25bc8dd581a417787112ffabddd0e93ce58232ece1d379f2b36fc99496152': '0.1.4',
  '67c5e051b0b08b19dfc52d474534f5644eeea2aa1fb279dfee3e1242e6150012': '0.1.5',
  '6a2175531c98cb0ef8f207fe0908d7ebbd10ddf6c6050b256a7b16c7ccc467c7': '0.1.6',
  'f036c57fcb19cb08518aeed93d06fe6aceae23da3f2e33150de08e19eb0efecd': '0.1.7',
  '94894236a7b836a4df4ffcd9121864cc6fb8e912cd893276c1fc6a76e63fdc4b': '0.1.8',
  '6a6e4a5d13b9e1f382568f589d7222d778434bb48491c5f24006c919d81e1adf': '0.1.9',
  'f21313a9036ebf58212fda837067ffb2eba96c3c162bb64e1b0c2d98b66f3da7': '0.1.10',
  '73256cafc3deced929e464238555968a7639e557dcb2c0971c2a1cba29e19993': '0.1.11',
  '3539a7b990169f64df75f78d5f923c3fbc491cd0ac3b0203ac89b35f70f9d4fb': '0.2.0',
  '926fbbfb86b5acb8e0d5f211646e437d86d84c7405ea25e81c3c82bf8da343b7': '0.3.0',
  '672f256b38f6cce61e94ae5e6cec31e34530ff67c38a45e70143efa926c88103': '0.4.0',
  '8cfb14106168c10dbdc63161bfb128e3a2c1e17413dd02c69fa203dc6c87fcb6': '0.4.1',
  '0ab91a9aa0faa13a5fec7253abdc9584528974bc9ca7f8c703297300dc71c600': '0.5.0',
  'e07015b3e12101897881dd2fa95bc9d84f0ceb12f8bc2df9c3d067a65ceea096': '0.6.0',
  'bf957425ee23316cc4dc86112fadd98d1774cdde6ca849837ca40bf06fcbcbe4': '0.6.1',
  '271ef25966a92dceaea5a7594c76d34592f259efff1595526d4800f67d3e4414': '0.7.0',
});

// Cleat's skill folder is small (17 files, under 300 KB in 0.6.x). Anything
// much larger is not Cleat, so it is not read twice.
const MAX_FILES = 200;
const MAX_BYTES = 4 * 1024 * 1024;

const RUNNING_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

// One SHA-256 over every file: sorted relative paths with '/' separators, each
// as path, NUL, byte length, NUL, content. CRLF is read as LF in text files so
// a Windows checkout matches. Only a .git folder is left out. Returns null for
// a folder that cannot be Cleat (a symlink or special file inside, or too big).
export async function folderHash(root) {
  const files = [];
  let total = 0;
  const walk = async (dir, rel) => {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      const path = rel ? `${rel}/${e.name}` : e.name;
      const full = join(dir, e.name);
      const info = await lstat(full);
      if (info.isSymbolicLink()) return false;
      if (info.isDirectory()) {
        if (e.name === '.git') continue;
        if ((await walk(full, path)) === false) return false;
      } else if (info.isFile()) {
        total += info.size;
        if (files.length >= MAX_FILES || total > MAX_BYTES) return false;
        files.push({ path, full });
      } else {
        return false;
      }
    }
    return true;
  };
  if ((await walk(root, '')) === false) return null;
  files.sort((a, b) => Buffer.compare(Buffer.from(a.path, 'utf8'), Buffer.from(b.path, 'utf8')));
  const hash = createHash('sha256');
  for (const f of files) {
    let data = await readFile(f.full);
    if (!data.includes(0)) data = Buffer.from(data.toString('latin1').replace(/\r\n/g, '\n'), 'latin1');
    hash.update(f.path, 'utf8').update('\0').update(String(data.length)).update('\0').update(data);
  }
  return hash.digest('hex');
}

let runningHash;
async function ownHash() {
  if (runningHash === undefined) runningHash = await folderHash(RUNNING_DIR).catch(() => null);
  return runningHash;
}

// { version, match: 'running' | 'release' } for an unmodified copy of Cleat,
// otherwise null.
export async function recogniseCleat(dir) {
  const hash = await folderHash(dir).catch(() => null);
  if (!hash) return null;
  if (hash === (await ownHash())) return { version: VERSION, match: 'running', hash };
  const version = RELEASE_HASHES[hash];
  return version ? { version, match: 'release', hash } : null;
}

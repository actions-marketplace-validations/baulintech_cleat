// The browser scan page (site/scan/) runs Cleat's own library with small
// stand-ins for the Node modules it imports. These tests keep the page's copy
// of the library current and check each stand-in against Node itself.
// qa/browser-scan.mjs compares whole reports in a real browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createHash, randomBytes } from 'node:crypto';
import net from 'node:net';
import path from 'node:path';
import { join } from 'node:path';
import { SRC, DEST, libFiles } from '../qa/sync-site-scan.mjs';
import { createHash as shimHash } from '../site/scan/shims/crypto.mjs';
import * as shimPath from '../site/scan/shims/path.mjs';
import { isIP as shimIsIP } from '../site/scan/shims/net.mjs';
import { Bytes, mount, readdir as shimReaddir, readFile as shimReadFile } from '../site/scan/shims/fs.mjs';

test('the site copy of the scanner library matches skills/cleat (run node qa/sync-site-scan.mjs)', async () => {
  const want = await libFiles();
  assert.deepEqual((await readdir(DEST)).sort(), want);
  for (const name of want) {
    assert.ok((await readFile(join(SRC, name))).equals(await readFile(join(DEST, name))), `${name} is out of date`);
  }
});

test('browser SHA-256 matches node:crypto, in one piece and in chunks', () => {
  for (const n of [0, 1, 55, 56, 63, 64, 65, 119, 120, 1000, 70000]) {
    const data = randomBytes(n);
    const want = createHash('sha256').update(data).digest('hex');
    assert.equal(shimHash('sha256').update(data).digest('hex'), want, `length ${n}`);
    const h = shimHash('sha256');
    for (let i = 0; i < n; i += 37) h.update(data.subarray(i, i + 37));
    assert.equal(h.digest('hex'), want, `chunked, length ${n}`);
  }
  const text = 'é skill \u{1F600}\n';
  assert.equal(shimHash('sha256').update(text).digest('hex'), createHash('sha256').update(text).digest('hex'));
});

test('browser path helpers match node:path for the paths the scan uses', () => {
  for (const [from, to] of [['/skill', '/skill/SKILL.md'], ['/skill', '/skill/scripts/a.sh'], ['/a/b', '/a/c/d']]) {
    assert.equal(shimPath.relative(from, to), path.posix.relative(from, to));
  }
  assert.equal(shimPath.join('/skill', 'x', '../y'), path.posix.join('/skill', 'x', '../y'));
  assert.equal(shimPath.resolve('/skill/'), '/skill');
  assert.equal(shimPath.basename('/my-skill'), 'my-skill');
});

test('browser isIP matches node:net', () => {
  for (const s of ['127.0.0.1', '10.0.0.255', '256.1.1.1', '1.2.3', '::1', 'fe80::1', '2001:db8::', '::ffff:10.0.0.1', 'example.com', '', '1:2:3', 'gg::1']) {
    assert.equal(shimIsIP(s), net.isIP(s), s);
  }
});

test('browser Buffer stand-in decodes like Node', () => {
  for (const s of ['aGVsbG8gd29ybGQ=', 'aGVs bG8\nd29y', 'a-_b', 'abc=def', 'YQ', '']) {
    assert.deepEqual([...Bytes.from(s, 'base64')], [...Buffer.from(s, 'base64')], s);
  }
  const raw = Uint8Array.from([104, 233, 0, 255]);
  assert.equal(Bytes.from(raw).toString('latin1'), Buffer.from(raw).toString('latin1'));
  assert.equal(Bytes.from(Buffer.from('é\u{1F600}')).toString('utf8'), 'é\u{1F600}');
  assert.equal(Bytes.from([0, 0, 1, 2]).readUInt32BE(0), Buffer.from([0, 0, 1, 2]).readUInt32BE(0));
});

test('the in-memory folder lists and reads what was mounted', async () => {
  mount('/s', [{ path: 'SKILL.md', bytes: Buffer.from('hi') }, { path: 'scripts/a.sh', bytes: Buffer.from('x') }]);
  const top = await shimReaddir('/s', { withFileTypes: true });
  assert.deepEqual(top.map((e) => [e.name, e.isDirectory()]).sort(), [['SKILL.md', false], ['scripts', true]]);
  assert.equal((await shimReadFile('/s/scripts/a.sh')).toString('utf8'), 'x');
});

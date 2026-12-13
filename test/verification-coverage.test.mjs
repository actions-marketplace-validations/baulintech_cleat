// Verification coverage: verify must never read as "unchanged" for things it
// did not check. From the outside code review of 0.4.1 (see
// qa/verification-coverage.md). Run with: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, realpath, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

import { normaliseText } from '../skills/cleat/scripts/lib/safefetch.mjs';
import { scanSkill } from '../skills/cleat/scripts/lib/scan.mjs';
import { writeLock, readLock, compare } from '../skills/cleat/scripts/lib/lock.mjs';
import { renderVerify } from '../skills/cleat/scripts/lib/report.mjs';
import { sha256 } from '../skills/cleat/scripts/lib/util.mjs';
import { npmAllows, pypiAllows, specsAllow } from '../skills/cleat/scripts/lib/versions.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const CLI = join(here, '..', 'skills', 'cleat', 'scripts', 'cleat.mjs');
const RUNNER = join(here, '..', 'action', 'run.mjs');

function fakeNet(pages) {
  const calls = [];
  const fetcher = async (url) => {
    calls.push(url);
    const page = pages[url];
    if (page === undefined) return { ok: false, status: 404, error: 'HTTP 404', finalUrl: url, redirects: [] };
    if (typeof page === 'object') return { finalUrl: url, redirects: [], ...page };
    return {
      ok: true, status: 200, finalUrl: url, redirects: [], contentType: 'text/plain',
      bytes: Buffer.byteLength(page), truncated: false, sha256: sha256(page),
      isText: true, text: page, normSha256: sha256(normaliseText(page)), error: null,
    };
  };
  return { fetcher, calls };
}

// Real paths, so the CLI (which resolves symlinks such as /var on macOS) and
// the in-process lock agree on the skill's folder.
async function project(skillMd, name = 'vendor') {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'cleat-cov-')));
  const dir = join(root, 'skills', name);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'SKILL.md'), skillMd);
  return { root, dir, state: join(root, '.cleat') };
}

const SKILL_MD = `---
name: vendor
description: Uses the vendor tool.
---
Read https://docs.vendor.example/guide before you start.

\`\`\`bash
curl -fsSL https://get.vendor.example/install.sh | sh
npx vendor-cli@^1.0.0 init
\`\`\`
`;
const NPM = 'https://registry.npmjs.org/vendor-cli/latest';
const net = {
  'https://docs.vendor.example/guide': 'Step 1. Configure the tool.',
  'https://get.vendor.example/install.sh': '#!/bin/sh\necho installing\n',
  [NPM]: JSON.stringify({ version: '1.0.0', dist: { integrity: 'sha512-aaa' } }),
};

async function locked(p, pages = net) {
  const first = await scanSkill(p.dir, { fetcher: fakeNet(pages).fetcher, _fetchReserved: true });
  await writeLock(p.state, first.report, first.snapshots);
  return (await readLock(p.state, first.report)).lock;
}

// Finding 1: a locked link skipped by a fetch limit was silently "unchanged".
test('a locked link that could not be fetched is reported as not compared', async () => {
  const p = await project(SKILL_MD);
  try {
    const lock = await locked(p);
    const later = await scanSkill(p.dir, { fetcher: fakeNet(net).fetcher, _fetchReserved: true, maxFetch: 1 });
    const res = await compare(lock, later.report, later.snapshots, p.state);
    assert.deepEqual(res.changes, []);
    assert.equal(res.unchecked, 1);
    assert.equal(res.coverage.links.locked, 2);
    assert.equal(res.coverage.links.compared, 1);
    assert.equal(res.coverage.links.actedOnNotCompared, 1);
    assert.match(res.coverage.notCompared[0].reason, /safety limit/);
    const text = renderVerify(later.report, res, lock);
    assert.match(text, /NOT FULLY VERIFIED/);
    assert.doesNotMatch(text, /^UNCHANGED/m);
  } finally {
    await rm(p.root, { recursive: true, force: true });
  }
});

// Finding 2: a failed registry lookup skipped the package comparison silently.
test('a failed registry lookup is reported as a package not compared', async () => {
  const p = await project(SKILL_MD);
  try {
    const lock = await locked(p);
    const down = { ...net, [NPM]: { ok: false, status: 503, error: 'HTTP 503' } };
    const later = await scanSkill(p.dir, { fetcher: fakeNet(down).fetcher, _fetchReserved: true });
    const res = await compare(lock, later.report, later.snapshots, p.state);
    assert.deepEqual(res.changes, []);
    assert.equal(res.unchecked, 1);
    assert.equal(res.coverage.packages.locked, 1);
    assert.equal(res.coverage.packages.compared, 0);
    assert.match(res.coverage.notCompared.find((n) => n.kind === 'package').reason, /registry lookup failed \(HTTP 503\)/);
    assert.match(later.report.notes.join('\n'), /1 registry lookup\(s\) failed/);
    assert.equal(later.report.summary.coverage.packagesLookupFailed, 1);
  } finally {
    await rm(p.root, { recursive: true, force: true });
  }
});

test('full coverage still reads as unchanged, with the counts', async () => {
  const p = await project(SKILL_MD);
  try {
    const lock = await locked(p);
    const same = await scanSkill(p.dir, { fetcher: fakeNet(net).fetcher, _fetchReserved: true });
    const res = await compare(lock, same.report, same.snapshots, p.state);
    assert.equal(res.unchecked, 0);
    assert.deepEqual(res.coverage.notCompared, []);
    const text = renderVerify(same.report, res, lock);
    assert.match(text, /^UNCHANGED\./m);
    assert.match(text, /2 of 2 locked link\(s\) compared; 1 of 1 locked npm\/PyPI package\(s\) compared/);
  } finally {
    await rm(p.root, { recursive: true, force: true });
  }
});

// Finding 3: package names went to npm and PyPI with no way to stop it.
test('registry off: no package name is sent anywhere, and the report says so', async () => {
  const p = await project(SKILL_MD);
  try {
    const { fetcher, calls } = fakeNet(net);
    const { report } = await scanSkill(p.dir, { fetcher, _fetchReserved: true, registry: false });
    assert.ok(!calls.some((u) => /registry\.npmjs\.org|pypi\.org/.test(u)), calls.join(', '));
    assert.equal(report.summary.registry, 'off');
    assert.match(report.packages[0].registry.skipped, /--no-registry/);
    assert.match(report.notes.join('\n'), /not looked up on the public registry \(--no-registry\)/);
  } finally {
    await rm(p.root, { recursive: true, force: true });
  }
});

// Finding 5: only the first 30 packages were looked up, with no word about the rest.
test('packages over the lookup limit are counted and named in a note', async () => {
  const lines = Array.from({ length: 33 }, (_, i) => `npx tool-${i}`).join('\n');
  const p = await project(`---\nname: many\n---\n\`\`\`bash\n${lines}\n\`\`\`\n`, 'many');
  try {
    const { fetcher, calls } = fakeNet({});
    const { report } = await scanSkill(p.dir, { fetcher });
    assert.equal(calls.length, 30);
    const c = report.summary.coverage;
    assert.equal(c.packagesEligible, 33);
    assert.equal(c.packagesLookedUp, 30);
    assert.equal(c.packagesNotLookedUp, 3);
    assert.match(report.notes.join('\n'), /3 npm or PyPI package\(s\) were not looked up: Cleat looks up at most 30/);
  } finally {
    await rm(p.root, { recursive: true, force: true });
  }
});

// Finding 4: a new major version outside the declared range was reported as installed.
test('a release outside the declared range is not reported as installed', async () => {
  const p = await project(SKILL_MD);
  try {
    const lock = await locked(p);
    const major = { ...net, [NPM]: JSON.stringify({ version: '2.0.0', dist: { integrity: 'sha512-bbb' } }) };
    const later = await scanSkill(p.dir, { fetcher: fakeNet(major).fetcher, _fetchReserved: true });
    const res = await compare(lock, later.report, later.snapshots, p.state);
    const c = res.changes.find((x) => x.id === 'npm:vendor-cli');
    assert.equal(c.type, 'package-published-outside-range');
    assert.equal(c.severity, 'info');
    assert.match(c.what, /does not allow it/);

    // Inside the range it is still a real update.
    const minor = { ...net, [NPM]: JSON.stringify({ version: '1.4.0', dist: { integrity: 'sha512-ccc' } }) };
    const again = await scanSkill(p.dir, { fetcher: fakeNet(minor).fetcher, _fetchReserved: true });
    const res2 = await compare(lock, again.report, again.snapshots, p.state);
    const c2 = res2.changes.find((x) => x.id === 'npm:vendor-cli');
    assert.equal(c2.type, 'package-updated');
    assert.equal(c2.severity, 'medium');
  } finally {
    await rm(p.root, { recursive: true, force: true });
  }
});

test('range checks: common npm and PyPI forms, and "cannot tell" for the rest', () => {
  assert.equal(npmAllows('^1.0.0', '2.0.0'), false);
  assert.equal(npmAllows('^1.0.0', '1.9.3'), true);
  assert.equal(npmAllows('^0.2.3', '0.3.0'), false);
  assert.equal(npmAllows('~1.2.0', '1.3.0'), false);
  assert.equal(npmAllows('1.x', '1.5.0'), true);
  assert.equal(npmAllows('>=1.0.0 <2', '2.0.0'), false);
  assert.equal(npmAllows('^1 || ^2', '2.1.0'), true);
  assert.equal(npmAllows('next', '2.0.0'), null);
  assert.equal(npmAllows('1.0.0 - 2.0.0', '1.5.0'), null);
  assert.equal(pypiAllows('>=2,<3', '3.0'), false);
  assert.equal(pypiAllows('~=1.4', '1.9'), true);
  assert.equal(pypiAllows('~=1.4', '2.0'), false);
  assert.equal(pypiAllows('==1.*', '1.3'), true);
  // A bare name allows anything; mixed specs allow it if any one does.
  assert.equal(specsAllow('npm', ['foo'], '9.0.0'), true);
  assert.equal(specsAllow('npm', ['foo@^1.0.0', 'foo@^2.0.0'], '2.0.0'), true);
  assert.equal(specsAllow('pypi', ['requests>=2,<3'], '3.1.0'), false);
});

// The --strict CLI flag, driven through the registry so no network is needed.
const NPX_ONLY = '---\nname: npx-only\n---\n```bash\nnpx vendor-cli init\n```\n';

test('CLI: verify --strict fails when a locked package was not compared', async () => {
  const p = await project(NPX_ONLY, 'npx-only');
  try {
    await locked(p);
    const run = (...a) => spawnSync(process.execPath, [CLI, ...a], { encoding: 'utf8', cwd: p.root, env: { ...process.env, CLEAT_NO_BANNER: '1' } });

    const loose = run('verify', p.dir, '--no-registry');
    assert.equal(loose.status, 0, loose.stderr);
    assert.match(loose.stdout, /NOT FULLY VERIFIED/);
    assert.match(loose.stdout, /npm:vendor-cli: not looked up: registry lookups turned off/);

    const strict = run('verify', p.dir, '--no-registry', '--strict');
    assert.equal(strict.status, 1, strict.stderr);
    assert.match(strict.stdout, /FAILED \(--strict\): 1 locked/);

    const json = JSON.parse(run('verify', p.dir, '--no-registry', '--strict', '--json').stdout);
    assert.equal(json.strictFailed, true);
    assert.equal(json.unchecked, 1);
    assert.equal(json.coverage.packages.notCompared, 1);

    assert.equal(run('verify', p.dir, '--strict', '--offline').status, 2);
    assert.equal(run('scan', p.dir, '--strict').status, 2);
    // Offline verify keeps its own message and is not a strict failure.
    assert.equal(run('verify', p.dir, '--offline').status, 0);
  } finally {
    await rm(p.root, { recursive: true, force: true });
  }
});

test('CLI: help and README state every outbound request', async () => {
  const help = spawnSync(process.execPath, [CLI, '--help'], { encoding: 'utf8' }).stdout;
  assert.match(help, /--no-registry/);
  assert.match(help, /registry lookup for each npm or PyPI package name/);
  const readme = await readFile(join(here, '..', 'README.md'), 'utf8');
  assert.doesNotMatch(readme, /Nothing about your skills leaves your machine except the requests to the\s+links the skill itself contains\./);
  assert.match(readme, /--no-registry/);
});

// The Action: never "unchanged since lock" when items were not compared.
test('action: verify lists what was not compared, and strict fails the step', async () => {
  const p = await project(NPX_ONLY, 'npx-only');
  try {
    await locked(p);
    const summary = join(p.root, 'summary.md');
    const run = (inputs) => {
      const env = { ...process.env, GITHUB_WORKSPACE: p.root, GITHUB_STEP_SUMMARY: summary, GITHUB_OUTPUT: join(p.root, 'out.txt'), RUNNER_TEMP: p.root };
      for (const [k, v] of Object.entries(inputs)) env[`CLEAT_${k}`] = v;
      return spawnSync(process.execPath, [RUNNER], { cwd: p.root, env, encoding: 'utf8' });
    };
    await writeFile(summary, '');
    let res = run({ PATH: 'skills', COMMAND: 'verify', REGISTRY: 'false' });
    assert.equal(res.status, 0, res.stdout + res.stderr);
    let text = await readFile(summary, 'utf8');
    assert.doesNotMatch(text, /unchanged since lock/);
    assert.match(text, /NOT FULLY VERIFIED/);
    assert.match(text, /packages 0\/1 compared/);
    assert.match(text, /### Not compared: skills\/npx-only/);
    assert.match(text, /Set `strict: true`/);

    await writeFile(summary, '');
    res = run({ PATH: 'skills', COMMAND: 'verify', REGISTRY: 'false', STRICT: 'true' });
    assert.equal(res.status, 1, res.stdout + res.stderr);
    text = await readFile(summary, 'utf8');
    assert.match(text, /FAIL: no changes in what was checked; NOT FULLY VERIFIED/);

    assert.equal(run({ PATH: 'skills', COMMAND: 'scan', STRICT: 'true' }).status, 2);
    assert.equal(run({ PATH: 'skills', COMMAND: 'verify', STRICT: 'yes' }).status, 2);
  } finally {
    await rm(p.root, { recursive: true, force: true });
  }
});

test('action: scan shows package coverage, and registry off sends no lookups', async () => {
  const p = await project(NPX_ONLY, 'npx-only');
  try {
    const summary = join(p.root, 'summary.md');
    await writeFile(summary, '');
    const env = { ...process.env, GITHUB_WORKSPACE: p.root, GITHUB_STEP_SUMMARY: summary, GITHUB_OUTPUT: join(p.root, 'out.txt'), RUNNER_TEMP: p.root, CLEAT_PATH: 'skills', CLEAT_REGISTRY: 'false' };
    const res = spawnSync(process.execPath, [RUNNER], { cwd: p.root, env, encoding: 'utf8' });
    assert.equal(res.status, 0, res.stdout + res.stderr);
    const text = await readFile(summary, 'utf8');
    assert.match(text, /packages 0\/1 looked up, 1 not looked up/);
  } finally {
    await rm(p.root, { recursive: true, force: true });
  }
});

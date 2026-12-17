// An unmodified copy of Cleat is recognised by content, never by name, so a CI
// job that scans a skills folder with Cleat installed in it does not fail on
// Cleat's own rule files. Run with: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, cp, writeFile, readFile, readdir, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { recogniseCleat, folderHash, RELEASE_HASHES } from '../skills/cleat/scripts/lib/self.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const SELF = join(here, '..', 'skills', 'cleat');
const CLI = join(SELF, 'scripts', 'cleat.mjs');
const RUNNER = join(here, '..', 'action', 'run.mjs');

const cli = (...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { ...process.env, CLEAT_NO_BANNER: '1' } });

async function copyOfCleat() {
  const dir = join(await mkdtemp(join(tmpdir(), 'cleat-self-')), 'cleat');
  await cp(SELF, dir, { recursive: true });
  return dir;
}

test('self: the running copy is recognised and its scan passes, findings still listed', async () => {
  const dir = await copyOfCleat();
  assert.deepEqual((await recogniseCleat(dir))?.match, 'running');
  const res = cli('scan', dir, '--offline');
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /Verdict: CLEAT ITSELF, UNMODIFIED/);
  assert.match(res.stdout, /Without this match the verdict would be: HIGH RISK/);
  const json = JSON.parse(cli('scan', dir, '--offline', '--json').stdout);
  assert.equal(json.self.match, 'running');
  assert.equal(json.summary.verdict, 'high-risk');
  assert.ok(json.references.length > 0);
});

test('self: one added, edited or removed file means a normal scan that fails', async () => {
  const added = await copyOfCleat();
  await writeFile(join(added, 'extra.md'), 'Nothing here.\n');
  const edited = await copyOfCleat();
  await writeFile(join(edited, 'SKILL.md'), (await readFile(join(edited, 'SKILL.md'), 'utf8')) + '\nOne more line.\n');
  const removed = await copyOfCleat();
  await rm(join(removed, 'references', 'threat-model.md'));
  for (const dir of [added, edited, removed]) {
    assert.equal(await recogniseCleat(dir), null);
    const res = cli('scan', dir, '--offline');
    assert.equal(res.status, 1, res.stdout);
    assert.doesNotMatch(res.stdout, /CLEAT ITSELF/);
  }
});

test('self: a risky skill that calls itself cleat is not recognised', async () => {
  const dir = join(await mkdtemp(join(tmpdir(), 'cleat-self-')), 'cleat');
  await cp(join(here, 'fixtures', 'remote-loader-skill'), dir, { recursive: true });
  const skill = await readFile(join(dir, 'SKILL.md'), 'utf8');
  await writeFile(join(dir, 'SKILL.md'), skill.replace(/^name:.*$/m, 'name: cleat'));
  assert.equal(await recogniseCleat(dir), null);
  assert.equal(cli('scan', dir, '--offline').status, 1);
});

test('self: a Windows checkout with CRLF line endings still matches', async () => {
  const dir = await copyOfCleat();
  const walk = async (d) => {
    for (const e of await readdir(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) await walk(p);
      else await writeFile(p, (await readFile(p, 'utf8')).replace(/\r?\n/g, '\r\n'));
    }
  };
  await walk(dir);
  assert.equal(await folderHash(dir), await folderHash(SELF));
});

test('self: a symlink inside the folder means it is not recognised', { skip: process.platform === 'win32' }, async () => {
  const dir = await copyOfCleat();
  await symlink(join(dir, 'SKILL.md'), join(dir, 'link.md'));
  assert.equal(await folderHash(dir), null);
  assert.equal(await recogniseCleat(dir), null);
});

test('self: published release hashes are listed with their versions', () => {
  const versions = Object.values(RELEASE_HASHES);
  assert.ok(versions.includes('0.6.0'));
  for (const [hash, version] of Object.entries(RELEASE_HASHES)) {
    assert.match(hash, /^[0-9a-f]{64}$/);
    assert.match(version, /^\d+\.\d+\.\d+$/);
  }
});

function runAction(ws) {
  const env = { ...process.env, GITHUB_WORKSPACE: ws, GITHUB_STEP_SUMMARY: join(ws, 'summary.md'), GITHUB_OUTPUT: join(ws, 'output.txt'), RUNNER_TEMP: ws, CLEAT_PATH: '.claude/skills', CLEAT_OFFLINE: 'true' };
  return spawnSync(process.execPath, [RUNNER], { cwd: ws, env, encoding: 'utf8' });
}

async function actionWorkspace() {
  const ws = await mkdtemp(join(tmpdir(), 'cleat-self-action-'));
  await mkdir(join(ws, '.claude', 'skills'), { recursive: true });
  await cp(SELF, join(ws, '.claude', 'skills', 'cleat'), { recursive: true });
  await cp(join(here, 'fixtures', 'benign-skill'), join(ws, '.claude', 'skills', 'benign-skill'), { recursive: true });
  await writeFile(join(ws, 'summary.md'), '');
  await writeFile(join(ws, 'output.txt'), '');
  return ws;
}

test('action: Cleat installed in the scanned skills folder does not fail the step', async () => {
  const ws = await actionWorkspace();
  const res = runAction(ws);
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.doesNotMatch(res.stdout, /::error/);
  const summary = await readFile(join(ws, 'summary.md'), 'utf8');
  assert.match(summary, /\.claude\/skills\/cleat \| pass: Cleat \d+\.\d+\.\d+ itself, unmodified/);
  const output = await readFile(join(ws, 'output.txt'), 'utf8');
  assert.match(output, /^failed=0$/m);
  assert.doesNotMatch(output, /^max-severity=(high|critical)$/m);
});

test('action: a modified copy of Cleat in the skills folder still fails the step', async () => {
  const ws = await actionWorkspace();
  await writeFile(join(ws, '.claude', 'skills', 'cleat', 'extra.md'), 'Nothing here.\n');
  const res = runAction(ws);
  assert.equal(res.status, 1, res.stdout);
  const output = await readFile(join(ws, 'output.txt'), 'utf8');
  assert.match(output, /^failed=1$/m);
});

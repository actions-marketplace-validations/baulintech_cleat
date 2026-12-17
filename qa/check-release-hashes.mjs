#!/usr/bin/env node
// Checks that every release tag older than the current version has its hash in
// RELEASE_HASHES (skills/cleat/scripts/lib/self.mjs), and that each listed hash
// is right. Run from a checkout with tags (CI uses fetch-depth: 0):
//   node qa/check-release-hashes.mjs
// Exits 1 with the line to add when a release is missing.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { folderHash, RELEASE_HASHES } from '../skills/cleat/scripts/lib/self.mjs';
import { VERSION } from '../skills/cleat/scripts/lib/util.mjs';

const parse = (v) => v.replace(/^v/, '').split('.').map(Number);
const older = (a, b) => {
  const [x, y] = [parse(a), parse(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i];
  return false;
};
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

const tags = git('tag', '--list', 'v*').split('\n').map((t) => t.trim())
  .filter((t) => /^v\d+\.\d+\.\d+$/.test(t) && older(t, VERSION));
if (!tags.length) {
  process.stderr.write('No release tags found. Fetch tags first (git fetch --tags, or fetch-depth: 0 in CI).\n');
  process.exit(2);
}

const listed = new Map(Object.entries(RELEASE_HASHES).map(([h, v]) => [v, h]));
const problems = [];
for (const tag of tags) {
  const version = tag.slice(1);
  const dir = mkdtempSync(join(tmpdir(), 'cleat-release-'));
  try {
    git('-c', 'core.autocrlf=false', 'worktree', 'add', '--detach', '--quiet', dir, tag);
    const hash = await folderHash(join(dir, 'skills', 'cleat'));
    if (listed.get(version) !== hash) problems.push(`  '${hash}': '${version}',`);
  } finally {
    git('worktree', 'remove', '--force', dir);
    rmSync(dir, { recursive: true, force: true });
  }
}

if (problems.length) {
  process.stderr.write(`RELEASE_HASHES in skills/cleat/scripts/lib/self.mjs is missing or wrong for ${problems.length} release(s). Add or correct:\n${problems.join('\n')}\n`);
  process.exit(1);
}
process.stdout.write(`All ${tags.length} releases before ${VERSION} are listed in RELEASE_HASHES with the right hash.\n`);

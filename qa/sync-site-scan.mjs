// Copies the scanner's library into the website, for the browser scan page
// (site/scan/). Vercel serves only site/, so the page needs its own copy.
// Run after any change to skills/cleat/scripts/lib:
//   node qa/sync-site-scan.mjs
// test/site-scan.test.mjs fails if the copy is out of date.
import { readdir, readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
export const SRC = join(repo, 'skills/cleat/scripts/lib');
export const DEST = join(repo, 'site/scan/lib');

export async function libFiles() {
  return (await readdir(SRC)).filter((n) => n.endsWith('.mjs')).sort();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await rm(DEST, { recursive: true, force: true });
  await mkdir(DEST, { recursive: true });
  for (const name of await libFiles()) {
    await writeFile(join(DEST, name), await readFile(join(SRC, name)));
  }
  console.log(`Copied ${(await libFiles()).length} files to site/scan/lib`);
}

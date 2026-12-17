#!/usr/bin/env node
// Prints the content hash Cleat uses to recognise an unmodified copy of
// itself (skills/cleat/scripts/lib/self.mjs). Run on a release's
// skills/cleat folder when cutting the next release:
//   node qa/release-hash.mjs path/to/skills/cleat
import { folderHash } from '../skills/cleat/scripts/lib/self.mjs';

const dir = process.argv[2];
if (!dir) {
  process.stderr.write('Usage: node qa/release-hash.mjs <skills/cleat folder>\n');
  process.exit(2);
}
const hash = await folderHash(dir);
if (!hash) {
  process.stderr.write('Not hashable: the folder holds a symlink or special file, or is too large.\n');
  process.exit(1);
}
process.stdout.write(hash + '\n');

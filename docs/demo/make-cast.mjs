#!/usr/bin/env node
// Rebuilds docs/demo/cleat-demo.cast from a real offline scan of the test
// fixture with this checkout of Cleat. Only the timing is made up: the
// command is "typed", then each line of real output appears. The Limits
// section is left off to keep the recording short, and the repository path
// is shown as ~/cleat.
//   node docs/demo/make-cast.mjs
// Render the GIF with docs/demo/render-gif.py (needs Python and Pillow).
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const command = 'node cleat.mjs scan test/fixtures/remote-loader-skill --offline';
const res = spawnSync(process.execPath, [join(root, 'skills/cleat/scripts/cleat.mjs'), 'scan', 'test/fixtures/remote-loader-skill', '--offline'], {
  cwd: root, encoding: 'utf8', env: { ...process.env, CLEAT_NO_BANNER: '1' },
});
if (res.status !== 1) throw new Error(`Expected a high-risk scan (exit 1), got ${res.status}: ${res.stderr}`);
let lines = res.stdout.split('\n').map((l) => l.split(root).join('~/cleat'));
const limits = lines.indexOf('--- Limits ---');
if (limits > 0) lines = lines.slice(0, limits);
while (lines.length && lines[lines.length - 1] === '') lines.pop();

const prompt = '\u001b[1;32m$\u001b[0m ';
const events = [];
let t = 0.4;
events.push([t, 'o', prompt]);
t += 0.5;
for (const ch of command) { t += 0.035; events.push([+t.toFixed(3), 'o', ch]); }
t += 0.4; events.push([+t.toFixed(3), 'o', '\r\n']);
t += 0.3;
for (const line of [...lines, '']) { t += 0.06; events.push([+t.toFixed(3), 'o', `${line}\r\n`]); }
t += 0.3; events.push([+t.toFixed(3), 'o', prompt]);
t += 3.5; events.push([+t.toFixed(3), 'o', '']);

const width = Math.max(110, ...lines.map((l) => l.length + 1));
const out = [JSON.stringify({ version: 2, width, height: 34, timestamp: 0 }), ...events.map((e) => JSON.stringify(e))];
writeFileSync(join(root, 'docs/demo/cleat-demo.cast'), out.join('\n') + '\n');
console.log(`Wrote docs/demo/cleat-demo.cast: ${lines.length} lines, ${t.toFixed(1)} s, width ${width}.`);

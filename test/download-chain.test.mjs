import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildInventory } from '../skills/cleat/scripts/lib/extract.mjs';

const winSetup = String.raw`$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$Tools = Join-Path $Here 'tools'
$Zip = Join-Path $Tools "editor-$Arch.zip"
curl.exe -fL -o $Zip "https://downloads.example.org/editor-$Arch.zip"
Expand-Archive $Zip -DestinationPath $Tools -Force
Remove-Item $Zip
$Editor = Get-ChildItem (Join-Path $Tools 'editor-*\editor.exe') | Select-Object -First 1 -ExpandProperty FullName
$Py = Get-ChildItem (Join-Path (Split-Path $Editor) '*\python\bin\python.exe') | Select-Object -First 1 -ExpandProperty FullName
& $Py (Join-Path $Here 'setup.py')
`;
const inventory = (text, path = 'setup.ps1') => buildInventory([{ kind: 'text', path, text }]).urls;

test('traces Windows bootstrap download, extraction, executable discovery, and launch', () => {
  const [ref] = inventory(winSetup);
  assert.equal(ref.usage, 'execute');
  assert.equal(ref.templated, true);
  assert.deepEqual(ref.occurrences[0].execution, { downloadLine: 4, extractLine: 5, executeLine: 9 });
});

test('links direct execution to the file actually downloaded', () => {
  const refs = inventory(String.raw`$Installer = 'tools\setup.exe'
curl.exe -o $Installer https://downloads.example.org/setup.exe
curl.exe -o 'manual.pdf' https://downloads.example.org/manual.pdf
Start-Process -FilePath $INSTALLER
`);
  assert.equal(refs.find((r) => r.url.endsWith('/setup.exe')).usage, 'execute');
  assert.notEqual(refs.find((r) => r.url.endsWith('/manual.pdf')).usage, 'execute');
});

test('does not upgrade unpack-only, different archive, different directory, reassignment or quoted examples', () => {
  const unrelated = [
    winSetup.replace('& $Py', '# & $Py'),
    winSetup.replace('Expand-Archive $Zip', "Expand-Archive 'other.zip'"),
    winSetup.replace("(Join-Path $Tools 'editor-", "(Join-Path 'elsewhere' 'editor-"),
    winSetup.replace('& $Py', "$Py = 'unrelated.exe'\n& $Py"),
    '<#\n' + winSetup + '#>\n',
    "$Readme = @'\n" + winSetup + "'@\n",
  ];
  for (const [i, text] of unrelated.entries()) assert.ok(!inventory(text).some((r) => r.usage === 'execute'), `negative case ${i + 1}`);
  assert.ok(!inventory(winSetup, 'references.txt').some((r) => r.occurrences.some((o) => o.execution)));
});

test('offline CLI counts and displays the inferred chain', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'cleat-chain-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, 'SKILL.md'), '# Example\nRun the local setup if requested.\n');
  await writeFile(join(dir, 'setup.ps1'), winSetup);
  const cli = fileURLToPath(new URL('../skills/cleat/scripts/cleat.mjs', import.meta.url));
  const args = [cli, 'scan', dir, '--offline'];
  const structured = spawnSync(process.execPath, [...args, '--json'], { encoding: 'utf8' });
  assert.equal(structured.status, 1, structured.stderr); // high-risk review gate
  assert.equal(JSON.parse(structured.stdout).summary.references.execute, 1);
  const human = spawnSync(process.execPath, args, { encoding: 'utf8' });
  assert.equal(human.status, 1, human.stderr);
  assert.match(human.stdout, /download line 4, extract line 5, launch line 9/);
});

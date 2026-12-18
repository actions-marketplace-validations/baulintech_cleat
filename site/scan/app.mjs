// The Cleat scan page. Runs Cleat's own offline scan on files the person
// pastes or picks. Everything happens in this tab: the page's Content
// Security Policy blocks every network request, so nothing can be sent.
import { mount, Bytes } from './shims/fs.mjs';

globalThis.Buffer ??= Bytes; // the scanner's file walk uses Buffer.alloc
const { scanSkill } = await import('./lib/scan.mjs');
const { renderScan } = await import('./lib/report.mjs');
const { renderCards } = await import('./view.mjs');

const MAX_FILES = 500;
const MAX_TOTAL = 20 * 1024 * 1024;
const $ = (id) => document.getElementById(id);
const enc = new TextEncoder();
let picked = null; // { name, entries } from the folder picker

const BADGE = {
  'high-risk': ['High risk', 'Do not install or run this skill until a person has reviewed the items below.'],
  review: ['Review', 'Nothing conclusive, but some items deserve a look before you trust this skill.'],
  'no-red-flags': ['No red flags', 'Nothing found in the skill\u2019s own text. This is not a guarantee of safety.'],
};

function show(report) {
  const [label, line] = BADGE[report.summary.verdict];
  const badge = $('badge');
  badge.textContent = label;
  badge.className = `badge ${report.summary.verdict}`;
  $('verdict-line').textContent = line;
  renderCards(report, $('cards'));
  $('report').textContent = renderScan(report);
  $('raw').open = false;
  $('result').hidden = false;
  $('result').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function fail(message) {
  $('error').textContent = message;
  $('error').hidden = false;
}

async function run() {
  $('error').hidden = true;
  let name;
  let entries;
  if (picked) {
    ({ name, entries } = picked);
  } else {
    const text = $('skill').value;
    if (!text.trim()) return fail('Paste the contents of a SKILL.md first, or choose a skill folder.');
    name = 'pasted-skill';
    entries = [{ path: 'SKILL.md', bytes: enc.encode(text) }];
  }
  $('scan').disabled = true;
  $('scan').textContent = 'Scanning...';
  try {
    mount(`/${name}`, entries);
    const { report } = await scanSkill(`/${name}`, { offline: true, registry: false });
    show(report);
  } catch (e) {
    fail(`The scan stopped with an error: ${e.message}`);
  } finally {
    $('scan').disabled = false;
    $('scan').textContent = 'Scan';
  }
}

$('folder').addEventListener('change', async (ev) => {
  const list = [...ev.target.files];
  if (!list.length) return;
  if (list.length > MAX_FILES) return fail(`That folder has ${list.length} files. The browser scan takes up to ${MAX_FILES}; use the command-line scan for larger skills.`);
  const total = list.reduce((n, f) => n + f.size, 0);
  if (total > MAX_TOTAL) return fail('That folder is over 20 MB. Use the command-line scan for large skills.');
  const name = list[0].webkitRelativePath.split('/')[0] || 'skill';
  const entries = [];
  for (const f of list) {
    const path = f.webkitRelativePath.split('/').slice(1).join('/') || f.name;
    entries.push({ path, bytes: new Uint8Array(await f.arrayBuffer()) });
  }
  picked = { name, entries };
  $('picked').textContent = `Folder "${name}", ${entries.length} file(s). The text box is ignored while a folder is chosen.`;
  $('clear').hidden = false;
  $('error').hidden = true;
});

$('clear').addEventListener('click', () => {
  picked = null;
  $('folder').value = '';
  $('picked').textContent = '';
  $('clear').hidden = true;
});

$('scan').addEventListener('click', run);
$('scan').disabled = false;

$('copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('report').textContent); $('copy').textContent = 'Copied'; }
  catch { $('copy').textContent = 'Select the text to copy'; }
  setTimeout(() => { $('copy').textContent = 'Copy text report'; }, 2000);
});

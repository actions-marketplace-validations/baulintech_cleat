// Card view of a Cleat scan report, for reading on any screen size. It uses
// the same report object and the same wording as the text report
// (lib/report.mjs), laid out as a summary row and one card per item.
// Everything from the skill is set with textContent, never as HTML.
import { describeSkillAction } from './lib/report.mjs';

const RANK = { info: 0, low: 1, medium: 2, high: 3, critical: 4 };
const USAGE = { execute: 'Runs as code', download: 'Downloads', instruction: 'Agent told to read', mention: 'Mention' };
const MAIN = 2; // medium and above are shown open; info and low are folded away

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
const where = (o) => `${o.file}:${o.line}${o.hidden ? ` (hidden in ${o.hidden})` : ''}`;
const titleOf = (id) => id.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());

function card({ severity, kind, title, mono, found, reasons, quotes = [], extra = [] }) {
  const c = el('article', `card sev-${severity}`);
  const head = el('div', 'card-head');
  head.append(el('span', `sev sev-${severity}`, severity.toUpperCase()));
  if (kind) head.append(el('span', 'kind', kind));
  c.append(head);
  c.append(el('div', mono ? 'card-title mono' : 'card-title', title));
  if (found) c.append(el('div', 'found', found));
  if (reasons.length) {
    const ul = el('ul', 'reasons');
    for (const r of reasons) ul.append(el('li', '', r));
    c.append(ul);
  }
  for (const q of quotes) {
    const box = el('div', 'quote');
    box.append(el('span', 'quote-label', q.label || 'From the skill (untrusted)'));
    box.append(el('code', '', q.text));
    c.append(box);
  }
  for (const x of extra) c.append(x);
  return c;
}

function linkCard(ref) {
  const reasons = ref.flags.map((f) => f.why);
  if (ref.usage === 'execute') reasons.push('The skill runs this content as code.');
  if (ref.immutable) reasons.push('Pinned to a specific commit, so the content should not change.');
  const n = ref.occurrences.length;
  return card({
    severity: ref.severity, kind: USAGE[ref.usage] || ref.usage, title: ref.url, mono: true,
    found: `Found in ${ref.occurrences.slice(0, 3).map(where).join(', ')}${n > 3 ? `, and ${n - 3} more` : ''}`,
    reasons,
  });
}

function packageCard(pkg) {
  const extra = [];
  const acts = (pkg.actions || []).filter((a) => a.kind !== 'none').slice(0, 4);
  if (acts.length) {
    const ul = el('ul', 'reasons');
    for (const a of acts) ul.append(el('li', '', `${a.file}:${a.line}: ${describeSkillAction(a)}${a.example ? ' (an example in the docs)' : ''}`));
    extra.push(ul);
  }
  return card({
    severity: pkg.severity, kind: pkg.exec ? 'Runs a package' : 'Installs a package',
    title: `${pkg.ecosystem}: ${pkg.specs.join(', ')}`, mono: true,
    found: `Found in ${pkg.occurrences.slice(0, 3).map(where).join(', ')}`,
    reasons: pkg.flags.map((f) => f.why), extra,
  });
}

function findingCard(f) {
  const quotes = [];
  if (f.excerpt) quotes.push({ text: f.excerpt, label: `Line ${f.line ?? '?'} (untrusted)` });
  if (f.also) quotes.push({ text: f.also.excerpt, label: `Line ${f.also.line} (untrusted)` });
  return card({
    severity: f.severity, kind: 'In the skill files', title: titleOf(f.id),
    found: `${f.file}${f.line ? `:${f.line}` : ''}${f.layer ? `, inside ${f.layer}` : ''}${f.count > 1 ? `, ${f.count} times` : ''}`,
    reasons: [f.why], quotes,
  });
}

function chips(report) {
  const s = report.summary;
  const r = s.references;
  const row = el('div', 'chips');
  const items = [
    ['Runs as code', r.execute, true], ['Downloads', r.download, true], ['Agent told to read', r.instruction, false],
    ['Hidden from a normal read', s.hidden, true], ['Packages', s.packages, false], ['Mentions', r.mention, false],
  ];
  for (const [label, n, risky] of items) {
    const chip = el('span', `chip${n && risky ? ' hot' : ''}`);
    chip.append(el('b', '', String(n)), document.createTextNode(` ${label}`));
    row.append(chip);
  }
  return row;
}

export function renderCards(report, root) {
  root.replaceChildren();
  root.append(chips(report));
  const all = [
    ...report.references.map((x) => [x, linkCard]),
    ...report.packages.map((x) => [x, packageCard]),
    ...report.findings.map((x) => [x, findingCard]),
  ].sort((a, b) => RANK[b[0].severity] - RANK[a[0].severity]);
  const main = all.filter(([x]) => RANK[x.severity] >= MAIN);
  const minor = all.filter(([x]) => RANK[x.severity] < MAIN);
  if (main.length) {
    root.append(el('h3', 'group', `${main.length} item(s) to review`));
    for (const [x, make] of main) root.append(make(x));
  } else {
    root.append(el('p', 'none', 'Nothing at medium severity or above.'));
  }
  if (minor.length) {
    const d = el('details', 'minor');
    d.append(el('summary', '', `${minor.length} lower-severity item(s)`));
    for (const [x, make] of minor) d.append(make(x));
    root.append(d);
  }
  if (report.notes.length) {
    const box = el('div', 'notes');
    box.append(el('h3', 'group', 'Notes'));
    const ul = el('ul', 'reasons');
    for (const n of report.notes) ul.append(el('li', '', n));
    box.append(ul);
    root.append(box);
  }
}

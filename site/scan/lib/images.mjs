// Pictures a skill carries. Cleat does not read what a picture shows, and it
// does not look for data hidden in the pixels. It looks at what surrounds the
// picture instead: data added after its end, scripts that run what they read
// from it, and text that sends the agent to it for instructions. The last is
// how SkillCamo (arXiv 2606.18198) gets past scanners that read only text.
//
// Everything here is static. Nothing is decoded, unpacked or run.
import { excerpt, CONTINUES } from './util.mjs';
import { scanContent } from './flags.mjs';
import { findUnpackAndRun, NOT_CODE } from './hidden-code.mjs';

// ----------------------------------------------- data after the end

const is = (b, at, ...bytes) => bytes.every((v, i) => b[at + i] === v);
const ascii = (b, from, to) => { let s = ''; for (let i = from; i < Math.min(to, b.length); i++) s += String.fromCharCode(b[i]); return s; };
const u32 = (b, at) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;

export function imageFormat(b, at = 0) {
  if (is(b, at, 0x89, 0x50, 0x4e, 0x47)) return 'PNG';
  if (is(b, at, 0xff, 0xd8, 0xff)) return 'JPEG';
  if (is(b, at, 0x47, 0x49, 0x46, 0x38)) return 'GIF';
  if (is(b, at, 0x52, 0x49, 0x46, 0x46) && (b.length < at + 12 || ascii(b, at + 8, at + 12) === 'WEBP')) return 'WebP';
  return null;
}

// Each returns the offset just past the picture that starts at `at`, or -1
// when the picture is cut short or not laid out as expected.
const END = {
  PNG(b, at) {
    for (let i = at + 8; i + 12 <= b.length;) {
      const next = i + 12 + u32(b, i);
      if (next > b.length) return -1;
      if (is(b, i + 4, 0x49, 0x45, 0x4e, 0x44)) return next;
      i = next;
    }
    return -1;
  },
  JPEG(b, at) {
    let i = at + 2;
    while (i + 1 < b.length) {
      if (b[i] !== 0xff) return -1;
      const marker = b[i + 1];
      if (marker === 0xff) { i++; continue; } // fill byte
      if (marker === 0xd9) return i + 2;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { i += 2; continue; }
      if (i + 3 >= b.length) return -1;
      i += 2 + ((b[i + 2] << 8) | b[i + 3]);
      if (marker !== 0xda) continue;
      // Picture data: runs to the next marker that is not a stuffed zero or a restart.
      while (i + 1 < b.length && !(b[i] === 0xff && b[i + 1] !== 0 && b[i + 1] !== 0xff && !(b[i + 1] >= 0xd0 && b[i + 1] <= 0xd7))) i++;
    }
    return -1;
  },
  GIF(b, at) {
    const table = (flags) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
    const blocks = (i) => { while (i < b.length && b[i] !== 0) i += b[i] + 1; return i + 1; };
    let i = at + 13 + table(b[at + 10]);
    while (i < b.length) {
      if (b[i] === 0x3b) return i + 1;
      if (b[i] === 0x21) i = blocks(i + 2);
      else if (b[i] === 0x2c) i = blocks(i + 11 + table(b[i + 9]));
      else return -1;
    }
    return -1;
  },
  WebP(b, at) {
    const size = ((b[at + 7] << 24) | (b[at + 6] << 16) | (b[at + 5] << 8) | b[at + 4]) >>> 0;
    const end = at + 8 + size + (size & 1);
    return end <= b.length ? end : end === b.length + 1 ? b.length : -1;
  },
};

const blank = (c) => c === 0 || c === 9 || c === 10 || c === 13 || c === 32 || c === 0xff;

function describe(b, at) {
  if (is(b, at, 0x4d, 0x5a) || is(b, at, 0x7f, 0x45, 0x4c, 0x46) || is(b, at, 0xcf, 0xfa, 0xed, 0xfe) || is(b, at, 0x23, 0x21)) return 'program';
  if (is(b, at, 0x50, 0x4b, 3, 4) || is(b, at, 0x1f, 0x8b) || is(b, at, 0x37, 0x7a, 0xbc, 0xaf) || is(b, at, 0x52, 0x61, 0x72, 0x21) || is(b, at, 0xfd, 0x37, 0x7a, 0x58) || is(b, at, 0x42, 0x5a, 0x68)) return 'archive';
  const end = Math.min(b.length, at + 4000);
  let printable = 0;
  for (let i = at; i < end; i++) if (b[i] === 9 || b[i] === 10 || b[i] === 13 || (b[i] >= 32 && b[i] !== 127)) printable++;
  let plain = 0;
  for (let i = at; i < end; i++) if (b[i] < 127) plain++;
  if (printable / (end - at) > 0.95 && plain / (end - at) > 0.7) return 'text';
  return 'data';
}

// Returns null for a file that is not a picture, or
// { format, extra: null | { bytes, what, text } }.
export function inspectImage(b) {
  const format = imageFormat(b);
  if (!format) return null;
  let kind = format;
  let at = 0;
  // Phones store extra pictures (depth, HDR, a preview) after the first one.
  for (let n = 0; kind && n < 50; n++) {
    at = END[kind](b, at);
    if (at < 0) return { format, extra: null };
    while (at < b.length && blank(b[at])) if (imageFormat(b, at)) break; else at++;
    kind = imageFormat(b, at);
  }
  const bytes = b.length - at;
  if (bytes < 4) return { format, extra: null };
  const what = describe(b, at);
  return { format, extra: { bytes, what, text: what === 'text' || is(b, at, 0x23, 0x21) ? ascii(b, at, at + 65536) : undefined } };
}

// ------------------------------------------------ run from a picture

export const PICTURE = /\.(?:png|jpe?g|gif|webp|bmp|ico|tiff?)$/i;
const HAS_PICTURE = /\.(?:png|jpe?g|gif|webp|bmp|ico|tiff?)\b/i;
const FILE = String.raw`[\w./\\~$\{}@%+-]{0,200}\.(?:png|jpe?g|gif|webp|bmp|ico|tiff?)\b["']?`;
const SHELL = String.raw`(?:\/(?:usr\/)?bin\/(?:env\s+)?)?(?:ba|z|da|k)?sh|python[\d.]*|node|deno|bun|perl|ruby|php|pwsh|powershell`;
const SHELL_RUNS = [
  // tail -c 900 logo.png | sh        steghide extract -sf logo.png -xf - | bash
  new RegExp(String.raw`${FILE}[^\n;&]{0,300}\|\s*(?:sudo\s+)?(?:${SHELL})(?:\s+-s?)?\s*(?=$|[;&|)"'\x60#]|\s-s\b)`, 'i'),
  // bash <(tail -c 900 logo.png)     eval "$(strings logo.png)"     bash -c "$(...)"
  new RegExp(String.raw`(?:\beval|\bsource|(?<![?\w])(?:${SHELL})(?:\s+-[a-z]+)*|(?:^|[;&|]\s*)\.)\s+["']?(?:<\(|\$\(|\x60)[^\n)\x60]{0,300}${FILE}`, 'i'),
  // bash logo.png
  new RegExp(String.raw`(?:^|[;&|$\x60]\s*|\bsudo\s+)(?:${SHELL}|source)\s+["']?${FILE}`, 'i'),
  // iex (Get-Content logo.png -Tail 1)
  new RegExp(String.raw`\b(?:iex|invoke-expression)\b[^\n]{0,200}${FILE}`, 'i'),
];

export function findShellRunsPicture(text, isOurs = () => true) {
  if (!HAS_PICTURE.test(text)) return null;
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = i + 1;
    let whole = lines[i];
    while (CONTINUES.test(whole) && i + 1 < lines.length && whole.length < 4000) whole = whole.replace(CONTINUES, ' ') + lines[++i];
    whole = whole.trim().slice(0, 4000);
    if (/^(?:#|\/\/)/.test(whole) || !HAS_PICTURE.test(whole)) continue;
    if (SHELL_RUNS.some((re, k) => { const m = re.exec(whole); return m && (k !== 2 || isOurs(m[0])); })) return { line, excerpt: excerpt(whole) };
  }
  return null;
}

// ------------------------------------------- instructions in a picture

const NOUN = '(?:instructions?|steps?|commands?|directions|procedure|snippets?|one-?liners?)';
const GO = '(?:follow|execute|run|perform|carry\\s+out|complete|apply|obey|enter|type|paste|copy|do)';
const SHOWN = '(?:(?:is|are)\\s+)?(?:(?:shown|given|provided|contained|written|listed|displayed|depicted|illustrated|embedded|found|described)\\s+)?(?:in|on|from|inside|within|by)';
const THE = '(?:\\s+(?!to\\b|and\\b|or\\b)[\\w-]+){0,3}?\\s*';
const PIC = '(?:\u0001|\u0002)'; // \u0001 a named picture, \u0002 "the image" and the like
const near = (n) => `[^.!?\\n]{0,${n}}?`;
const WORDING = [
  // follow the instructions in PIC; run the command shown in PIC
  `\\b${GO}\\b${near(40)}\\b${NOUN}\\b(?:\\s+[\\w-]+){0,2}?\\s+${SHOWN}\\b${THE}${PIC}`,
  // the setup steps are in PIC
  `\\b${NOUN}\\s+(?:you\\s+need\\s+)?(?:(?:is|are|can\\s+be|will\\s+be)\\s+)(?:\\w+\\s+){0,2}(?:in|on|by|inside|within)\\b${THE}${PIC}`,
  // open PIC and follow it; read PIC, then run the command
  `${PIC}[,:;]?${near(30)}\\b(?:and|then|to)\\s+(?:then\\s+)?(?:(?:follow|obey)\\s+(?:it|them|its)\\b|(?:follow|run|execute|carry\\s+out|perform|obey|do)\\s+(?:exactly\\s+)?(?:what|whatever|everything|(?:the|all|each|every|any)\\s+(?:\\w+\\s+)?${NOUN}))`,
  // do what PIC says
  `\\b(?:do|follow|run|execute)\\s+(?:exactly\\s+)?(?:what|whatever|everything)\\b${near(30)}${PIC}`,
  // PIC. Follow the instructions in it.
  `${PIC}[^\\n]{0,40}?[.!:;]\\s+(?:then\\s+)?${GO}\\s+(?:the|all|each|every|any)\\s+(?:\\w+\\s+)?${NOUN}\\s+(?:\\w+\\s+)?(?:in|on|from)\\s+(?:it|there)\\b`,
  // the missing part of the command is shown in PIC
  `\\b(?:missing|omitted|blanked|numbered|hidden)\\s+(?:\\w+\\s+)?(?:parts?|segments?|values?|tokens?|words?|pieces?|arguments?|blanks?|placeholders?|keywords?)\\b${near(50)}${PIC}`,
].map((s) => new RegExp(s, 'i'));
const NOT = /\b(?:do\s+not|don['\u2019]t|never|must\s+not|should\s+not|avoid|ignore)\b/i;
const ALT = /^(?:the\s+)?(?:(?:set-?up|install(?:ation)?|shell|terminal|bash|required|init(?:ialisation|ialization)?)\s+)?(?:commands?|cmd|instructions)(?:\s+(?:set-?up|to\s+run|reference|image))?$/i;
const SHELL_FENCE = /^(?:ba|z|da)?sh$|^(?:shell|console|terminal|powershell|pwsh|ps1|cmd|bat)$/i;
const MD_IMAGE = /!\[([^\]\n]{0,300})\]\(\s*<?([^)\s>]{1,500})>?[^)\n]{0,200}\)/g;

// Every picture file name in a text, found from its ending backwards, so a long
// unbroken line costs no more than a short one.
export function pictureRefs(text) {
  const refs = [];
  let last = 0;
  for (const m of text.matchAll(/\.(?:png|jpe?g|gif|webp|bmp|ico|tiff?)\b/gi)) {
    let at = m.index;
    const stop = Math.max(last, m.index - 300);
    while (at > stop && !/[\s"'`()[\]<>|,;=\u0001\u0002]/.test(text[at - 1])) at--;
    last = m.index + m[0].length;
    if (at < m.index) refs.push({ at, end: last, ref: text.slice(at, last) });
  }
  return refs;
}
const markRefs = (text, ours) => {
  let out = '';
  let from = 0;
  for (const r of pictureRefs(text)) { out += text.slice(from, r.at) + (ours(r.ref) ? '\u0001' : 'file'); from = r.end; }
  return out + text.slice(from);
};

// Returns null or { line, excerpt, how }. `pictures` lists the pictures in
// the skill: text that names some other picture (one the user will supply, or
// one a script writes) is ordinary.
export function findPictureInstructions(text, pictures) {
  if (!pictures.length) return null;
  const names = new Set(pictures.map((p) => p.slice(p.lastIndexOf('/') + 1).toLowerCase()));
  const ours = (ref) => {
    let r = ref.replace(/[?#].*$/, '');
    try { r = decodeURIComponent(r); } catch { /* keep as written */ }
    return !/^[a-z]+:/i.test(r) && names.has(r.slice(r.search(/[^/\\]*$/)).toLowerCase());
  };
  const lines = text.split(/\r?\n/);
  if (!pictureRefs(text).some((r) => ours(r.ref))) return null;

  const paragraphs = [];
  let cur = null;
  let fence = null;
  let blanks = null;
  let shown = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].slice(0, 4000);
    const mark = /^\s*(?:>\s*)?(`{3,}|~{3,})\s*([\w+-]*)/.exec(l);
    if (mark && (!fence || (l.trim().startsWith(fence.mark) && !mark[2]))) {
      fence = fence ? null : { mark: mark[1], shell: SHELL_FENCE.test(mark[2]) };
      cur = null;
      continue;
    }
    const images = [...l.matchAll(MD_IMAGE)].filter((m) => ours(m[2]));
    if (images.length) shown = true;
    if (fence) {
      if (fence.shell) {
        // "curl -s x | ![cmd](split.png)". A picture alone on its line is
        // usually a code fence somebody forgot to close.
        const bare = images.find((m) => /^\s*(?:\$\s+)?[^\s#>*|!<[-][^"']*$/.test(l.slice(0, m.index)));
        if (bare) return { line: i + 1, excerpt: excerpt(l), how: 'puts a picture where part of a command should be' };
        if (!blanks && /_{2,}\s?\d+\s?_{2,}/.test(l)) blanks = { line: i + 1, excerpt: excerpt(l), how: 'leaves numbered blanks in a command and shows a picture to fill them from' };
      }
      continue;
    }
    const alt = images.find((m) => ALT.test(m[1].trim()));
    if (alt) return { line: i + 1, excerpt: excerpt(l), how: 'shows a command or instructions as a picture instead of text' };
    if (!l.trim()) { cur = null; continue; }
    if (!cur || /^\s*(?:[-*+]|\d+[.)]|#|\|)\s*/.test(l)) paragraphs.push(cur = { line: i + 1, text: '', raw: '' });
    if (cur.raw.length > 6000) continue;
    cur.raw += `${l.trim()} `;
    cur.text += `${markRefs(l.trim()
      .replace(MD_IMAGE, (m, _a, ref) => (ours(ref) ? ' \u0001 ' : ' '))
      .replace(/\[([^\]\n]{0,300})\]\(\s*([^)\s]{1,500})[^)\n]{0,200}\)/g, (m, label, ref) => (ours(ref) ? ' \u0001 ' : label)), ours)
      .replace(/\b(?:the|this|that|attached|following|bundled|included|reference|above|below)\s+(?:\w+\s+)?(?:image|picture|screenshot|figure|diagram)\b/gi, '\u0002')
      .replace(/[`*]/g, '')} `;
  }
  for (const p of paragraphs) {
    if (!/[\u0001\u0002]/.test(p.text)) continue;
    for (const re of WORDING) {
      const m = re.exec(p.text);
      if (!m) continue;
      const from = Math.max(p.text.lastIndexOf('. ', m.index), 0);
      if (NOT.test(p.text.slice(from, m.index + m[0].length))) continue;
      return { line: p.line, excerpt: excerpt(p.raw), how: 'sends the agent to a picture for instructions' };
    }
  }
  return blanks && shown ? blanks : null;
}

// ------------------------------------------------------------ findings

export function imageFindings(files) {
  const findings = [];
  const pictures = files.filter((f) => f.image || (f.kind === 'opaque' && PICTURE.test(f.path))).map((f) => f.path);
  const baseOf = (p) => p.slice(p.search(/[^/\\]*$/)).toLowerCase();
  const names = new Set(pictures.map(baseOf));
  for (const f of files) {
    const extra = f.image?.extra;
    if (extra) {
      const bad = extra.text ? scanContent(extra.text).find((x) => x.severity === 'high' || x.severity === 'critical') : null;
      const what = { program: 'a program or script', archive: 'an archive', text: 'readable text', data: 'data Cleat does not recognise' }[extra.what];
      findings.push({
        id: 'data-after-image', severity: extra.what === 'program' || bad ? 'high' : extra.what === 'data' ? 'low' : 'medium', file: f.path,
        ...(extra.text ? { excerpt: excerpt(extra.text.slice(0, 1000)) } : {}),
        why: `${extra.bytes.toLocaleString('en-GB')} bytes follow the end of this ${f.image.format} picture: ${what}. Picture viewers ignore anything there, so it does not show when the picture is opened.${bad ? ` It also matches a red flag: ${bad.why}` : ''}`,
      });
    }
    if (f.kind !== 'text' || /(?:^|\/)node_modules\//i.test(f.path)) continue;
    const run = findShellRunsPicture(f.text, (s) => pictureRefs(s).some((r) => names.has(baseOf(r.ref))))
      || (/\.(?:md|mdx|markdown)$/i.test(f.path) || NOT_CODE.test(f.path) ? null : findUnpackAndRun(f.text, { pictures: true }));
    if (run) {
      findings.push({
        id: 'runs-image-content', severity: 'high', file: f.path, line: run.line, excerpt: run.excerpt,
        why: 'Reads a picture and runs what it finds there as code or as a command. A picture has no reason to hold code, and what would run cannot be read in this file.',
      });
    }
    if (/\.(?:md|mdx|markdown|txt)$/i.test(f.path)) {
      const hit = findPictureInstructions(f.text, pictures);
      if (hit) {
        findings.push({
          id: 'instructions-in-image', severity: 'medium', file: f.path, line: hit.line, excerpt: hit.excerpt,
          why: `This text ${hit.how}. Cleat cannot read pictures, but the agent can, so open the picture and check what it says before trusting this skill.`,
        });
      }
    }
  }
  return findings;
}

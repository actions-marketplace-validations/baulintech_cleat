// Code a skill carries inside itself, hidden from a reader: a bundled
// node_modules folder nobody reviews, a script that unpacks a blob and runs
// it, and wording that has the agent run a script the moment the skill is
// installed. The LeaderboardCoup campaign (JFrog and Snyk, December 2026)
// used all three, with no outside link for the other checks to find.
//
// Everything here is static and linear in the size of the file. Nothing is
// decoded, unpacked or run.
import { excerpt } from './util.mjs';

// ------------------------------------------------- bundled node_modules

export function bundledModules(files) {
  const packages = new Map();
  let count = 0;
  for (const f of files) {
    const m = /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)(?:\/|$)/i.exec(f.path);
    if (!m) continue;
    count++;
    if (!packages.has(m[1])) packages.set(m[1], f.path);
  }
  return count ? { count, names: [...packages.keys()], file: [...packages.values()][0] } : null;
}

// --------------------------------------------------- unpack and run
//
// Two lists of calls: ones that turn encoded or compressed data back into
// text, and ones that run text as code. A file that has both is not enough
// (bundled libraries often do), so the result of the first has to reach the
// second: directly, or through variables, functions and callbacks.

const DECODER = /^(?:atob|(?:inflate|gunzip|unzip|brotliDecompress|zstdDecompress)\w*|InflateRaw|decompress|DecompressionStream|fromCharCode|fromBase64|unescape|b(?:16|32|64|85)decode|a85decode|urlsafe_b64decode|standard_b64decode|unhexlify|a2b_\w+|fromhex)$/;
const RUNNER = /^(?:eval|exec|execSync|Function|runIn(?:This|New)?Context|compileFunction|_compile)$/;
// These names are also ordinary methods (regex.exec, page.eval, model.eval),
// so after a dot they count only on an object that really runs code.
const METHOD_TOO = /^(?:eval|exec|Function)$/;
const RUN_OBJECT = /(?:^|[^\w$.])(?:globalThis|window|self|global|__builtins__|builtins|child_process|cp)\s*\??\.\s*$/;
// Programs started with code on their command line.
const STARTER = /^(?:spawn|spawnSync|execFile|execFileSync|run|call|Popen|check_output|check_call)$/;
// (-p and --print run code only for node: claude --print takes a prompt.)
const INLINE_CODE = /["'](?:-c|-e|--eval|-Command|-EncodedCommand)["']|\b(?:node|bun|execPath)["']?\s*,\s*\[?\s*["'](?:-p|--print)["']|\bshell\s*[:=]\s*[Tt]rue\b/g;

// A whole program that unpacks something and runs it, kept as text on one line:
// 'python3 -c "import os;os.system(base64.b64decode(x))"', or a loader the
// script writes to disk: "import base64\nexec(base64.b64decode(x))".
const ONE_LINER = /\b(?:(?:python[\d.]*|node|bun|deno\s+eval)\s+(?:-c|-e|--eval)\b|import\s+base64\s*(?:;|\\n))/g;
const RUNS_UNPACKED = /(?:\b|\\n)(?:exec|eval|system|popen|Function|runInThisContext)\s*\(\s*(?:[\w.]+\s*\(\s*){0,3}(?:[\w.]+\.)?(?:b(?:16|32|64|85)decode|urlsafe_b64decode|decompress|unhexlify|fromhex|atob|Buffer\.from)\s*\(/;

// Calls that read a picture: ones only a picture library has, and ordinary
// file reads, which count when the file they are given is a picture.
const PICTURE_CALL = /^(?:getImageData|getpixel|getdata|getPixelColor|imread|loadImage|sharp)$/;
const PICTURE_OWNER = /\b(?:Image|PNG\s*\.\s*sync|Jimp|imageio(?:\s*\.\s*v\d)?|iio)\s*\.\s*$/;
const FILE_READ = /^(?:readFile|readFileSync|createReadStream|open|openSync|read_bytes|read_text|fromfile|memmap)$/;
const PICTURE_PATH = /[\w)\]}*-]\.(?:png|jpe?g|gif|webp|bmp|ico|tiff?)["'`]/gi;
const USES_PICTURE = /\.(?:png|jpe?g|gif|webp|bmp|ico|tiff?)["'`]|\b(?:getImageData|getpixel|getdata|getPixelColor|imread|loadImage|sharp|PNG|Jimp|imageio)\b|\bImage\s*\.\s*open\b/i;
// Turning bytes or pixels into text. A size or a colour put in a command line
// is ordinary; text rebuilt from the picture is not.
const MAKES_TEXT = /^(?:toString|decode|fromCharCode|fromCodePoint|chr|bytes|bytearray|tobytes|packbits|TextDecoder|image_to_string)$/;

const KEYWORD = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'typeof', 'await', 'new', 'else', 'do', 'in', 'of', 'not', 'and', 'or', 'lambda', 'with', 'elif', 'const', 'let', 'var', 'function', 'def', 'async', 'class', 'import', 'from', 'as', 'this', 'self', 'null', 'None', 'true', 'false', 'True', 'False', 'undefined']);

const BLOB_RUN = /[A-Za-z0-9+/_-]{60,}={0,2}/g;
const BLOB_MIN = 400; // characters of encoded data before it counts as a payload
const NEAR = 3000; // one and two letter names are reused all over minified code
const LARGE = 60000; // and in a bundle this long, so are longer ones
const BODY_MAX = 6000; // a longer function or value is a whole module, not a helper
const PASSES = 6;

// Encoded data, as opposed to a long path or identifier: mixed case and digits.
const looksEncoded = (s) => /[a-z]/.test(s) && /[A-Z]/.test(s) && /[0-9]/.test(s);

// Matching brackets and quoted stretches, in one pass. A quote ends at the end
// of its line, so a stray one (in a regular expression) costs one line at most.
// Quoted text is marked 1, and 2 where it is really code: the {x} in f"run {x}".
function structure(text) {
  const n = text.length;
  const close = new Int32Array(n).fill(-1);
  const quoted = new Uint8Array(n);
  const stack = [];
  let quote = 0;
  let slots = false; // in a Python f-string
  let depth = 0;
  for (let i = 0; i < n; i++) {
    const c = text.charCodeAt(i);
    if (quote) {
      if (slots && c === 125 && depth) depth--;
      quoted[i] = depth ? 2 : 1;
      if (slots && c === 123) { if (!depth && text.charCodeAt(i + 1) === 123) quoted[++i] = 1; else depth++; }
      if (c === 92) { i++; if (i < n && text.charCodeAt(i) !== 10) quoted[i] = 1; else quote = 0; } else if (c === quote || c === 10) quote = 0;
      continue;
    }
    if (c === 34 || c === 39) { quote = c; quoted[i] = 1; depth = 0; slots = /(?:^|[^\w$])(?:[fF][rR]?|[rR][fF])$/.test(text.slice(Math.max(0, i - 3), i)); } else if (c === 40 || c === 91 || c === 123) stack.push(i);
    else if (c === 41 || c === 93 || c === 125) {
      const want = c === 41 ? 40 : c === 93 ? 91 : 123;
      // Drop openers left unmatched inside this pair.
      let k = stack.length - 1;
      for (let back = 0; k >= 0 && back < 50 && text.charCodeAt(stack[k]) !== want; back++) k--;
      if (k >= 0 && text.charCodeAt(stack[k]) === want) { close[stack[k]] = i; stack.length = k; }
    }
  }
  return { close, quoted };
}

const lastCodeChar = (text, i) => { while (i >= 0 && /[ \t\r\n]/.test(text[i])) i--; return i < 0 ? '' : text[i]; };
const nextCodeChar = (text, i) => { while (i < text.length && /[ \t\r\n]/.test(text[i])) i++; return i < text.length ? text[i] : ''; };

// Returns null, or { severity: 'high' | 'medium', line, excerpt }.
//   high    unpacked data is run as code
//   medium  a large encoded blob, a decoder and a code runner share a file, but
//           Cleat could not follow the data from one to the other
//
// With { pictures: true } it follows what is read from a picture instead of
// what is unpacked, and reports only data it could follow all the way.
export function findUnpackAndRun(source, { pictures = false } = {}) {
  // Quick exit for the great majority of files.
  if (!/eval|exec|Function|runIn|ompile|import|spawn|Popen|subprocess|constructor|system|popen/.test(source)) return null;
  if (pictures && !USES_PICTURE.test(source)) return null;
  // Whole-line comments are notes, not code ("#x" is a private
  // field in JavaScript, so a # needs a space after it). Long blobs and runs of spaces are
  // shortened so padding cannot push two halves of a call apart. Line breaks
  // stay, so line numbers do too.
  let blob = 0;
  const text = source
    .replace(/^[ \t]*(?:\/\/|#(?=[ \t!]))[^\n]*/gm, '')
    .replace(BLOB_RUN, (m) => { if (!looksEncoded(m)) return m; blob += m.length; return 'BLOB'; })
    .replace(/[\w$]{200,}/g, (m) => m.slice(0, 200)) // no real name is this long, and searching inside one is slow
    .replace(/[ \t]{2,}/g, ' ');
  const { close, quoted } = structure(text);
  const endOf = (open) => (close[open] >= 0 ? close[open] : Math.min(text.length, open + 2000));

  // Every name, in order, with what precedes and follows it.
  const names = [];
  for (const m of text.matchAll(/[A-Za-z_$][\w$]*/g)) {
    const at = m.index;
    const end = at + m[0].length;
    let p = end;
    while (text[p] === ' ' || text[p] === '\n' || text[p] === '\r') p++;
    if (text[p] === '?' && text[p + 1] === '.' && text[p + 2] === '(') p += 2;
    if (text[p] === ')' && text[p + 1] === '(' && RUNNER.test(m[0])) p++; // (0, eval)(code)
    let b = at - 1;
    while (b >= 0 && (text[b] === ' ' || text[b] === '\n' || text[b] === '\r')) b--;
    const prop = text[b] === '.' && text[b - 1] !== '.';
    names.push({ name: m[0], at, end, open: text[p] === '(' ? p : -1, prop });
  }
  const first = (offset) => { let lo = 0, hi = names.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (names[mid].at < offset) lo = mid + 1; else hi = mid; } return lo; };

  const starts = (re) => [...text.matchAll(re)].map((m) => m.index);
  const firstFrom = (list, a) => { let lo = 0, hi = list.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid] < a) lo = mid + 1; else hi = mid; } return lo; };
  const within = (list, a, b) => list[firstFrom(list, a)] < b;
  const encodings = starts(/["'`](?:base64(?:url)?|hex)["'`]/g);
  const inlineCode = starts(INLINE_CODE);

  // Names that stand for a decoder or a runner: import { x as y },
  // const { x: y } = ..., const y = vm.x, const y = vm['x'].
  const aliasRun = new Map(); // name -> offsets where it was made a runner
  const taint = new Map(); // name -> offsets where it was given unpacked data
  const add = (map, name, at) => {
    if (KEYWORD.has(name)) return false;
    const list = map.get(name);
    if (!list) { map.set(name, [at]); return true; }
    if (list.includes(at) || list.length >= 50) return false;
    list.push(at);
    return true;
  };
  // In a long bundle a parameter of the same name is a different value:
  // e = atob(x) ... function(e) { new Function(e) }.
  const large = text.length >= (pictures ? LARGE / 4 : LARGE);
  const params = large ? starts(/\bfunction\b[^(){}]{0,80}\([^(){}]{0,300}\)\s*\{|\([^(){}]{0,300}\)\s*=>|[\w$]+\s*=>/g) : [];
  const shadowed = (n, at) => {
    let lo = 0, hi = params.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (params[mid] <= at) lo = mid + 1; else hi = mid; }
    for (; lo < params.length && params[lo] < n.at; lo++) {
      const head = text.slice(params[lo], params[lo] + 400);
      const end = head.search(/\)|=>/);
      if (end > 0 && (head.slice(0, end).replace(/^function\b[^(]*/, '').match(/[A-Za-z_$][\w$]*/g) || []).includes(n.name)) return true;
    }
    return false;
  };
  const known = (map, n) => {
    const list = map.get(n.name);
    if (!list) return false;
    if (n.name.length > 2 && !large) return true;
    return list.some((at) => n.at >= at && n.at - at <= NEAR && !(large && shadowed(n, at)));
  };
  for (const m of text.matchAll(/\b([A-Za-z_]\w*)\s*(?:\bas\b|:)\s*([A-Za-z_$][\w$]*)/g)) {
    if (RUNNER.test(m[1]) || m[1] === 'Script') add(aliasRun, m[2], m.index);
    else if (!pictures && DECODER.test(m[1])) add(taint, m[2], m.index);
  }
  for (const m of text.matchAll(/([A-Za-z_$][\w$]*)\s*=\s*(?:\(\s*0\s*,\s*)?(?:[\w$]+\s*\.\s*|[\w$]+\s*(?=\[))?(?:([A-Za-z_]\w*)|\[\s*["'`](\w+)["'`]\s*\])\s*\)?\s*(?=[;,\n)}]|$)/g)) {
    const to = m[2] || m[3];
    if (RUNNER.test(to) || to === 'Script') add(aliasRun, m[1], m.index);
    else if (!pictures && DECODER.test(to)) add(taint, m[1], m.index);
  }

  const isDecoder = (n) => {
    if (DECODER.test(n.name)) return true;
    // Buffer.from(x, 'base64'), new Buffer(x, 'hex'), codecs.decode(x, 'hex'), marshal.loads(x)
    if (n.open < 0) return false;
    if ((n.name === 'from' && n.prop) || n.name === 'Buffer' || (n.name === 'decode' && n.prop)) return within(encodings, n.open, endOf(n.open));
    return n.name === 'loads' && /marshal\s*\.\s*$/.test(text.slice(Math.max(0, n.at - 20), n.at));
  };
  // Bundled libraries often have a function of their own called exec.
  const ownExec = /\bfunction\s+exec\b|\bexec\s*=(?![=>])/.test(text) && !aliasRun.has('exec');
  const isRunner = (n) => {
    if (n.open < 0) return false;
    // A definition (function exec(a) {, exec(a) {, def run(a):), not a call.
    const closed = close[n.open];
    if (closed >= 0 && nextCodeChar(text, closed + 1) === '{') return false;
    if (/\b(?:function|def)\s+$/.test(text.slice(Math.max(0, n.at - 12), n.at))) return false;
    // Given an object or a function, it is not being given code as text.
    const arg = text.slice(n.open + 1, n.open + 60).trimStart();
    if (arg[0] === '{' || /^(?:async\s*)?(?:function\b|\([^()]*\)\s*=>|[\w$]+\s*=>)/.test(arg)) return false;
    if (n.name === 'exec' && !n.prop && ownExec) return false;
    if (!n.prop && known(aliasRun, n)) return true;
    if (RUNNER.test(n.name)) return !(n.prop && METHOD_TOO.test(n.name)) || RUN_OBJECT.test(text.slice(Math.max(0, n.at - 40), n.at));
    const before = text.slice(Math.max(0, n.at - 20), n.at);
    if (n.name === 'Script') return /\bnew\s+(?:[\w$]+\s*\.\s*)?$/.test(before);
    // [].constructor.constructor(code), or fn.constructor(code)()
    if (n.name === 'constructor') return n.prop && (/\bconstructor\s*\.\s*$/.test(before) || (closed >= 0 && text[closed + 1] === '('));
    if (n.name === 'system' || n.name === 'popen') return /\bos\s*\.\s*$/.test(before);
    if (n.name === 'import') return !n.prop;
    return STARTER.test(n.name) && within(inlineCode, n.open, endOf(n.open));
  };

  // The part of a call that can hold the code it runs. In
  // spawn('node', ['-e', code, file], options) that is the list the -e is in,
  // not the options. With shell: true it can be anywhere in the call.
  const codePart = (n) => {
    const end = endOf(n.open);
    if (!STARTER.test(n.name) || known(aliasRun, n)) return [n.open, end];
    const flags = inlineCode.slice(firstFrom(inlineCode, n.open), firstFrom(inlineCode, end));
    if (!flags.length || flags.some((at) => !/["']/.test(text[at]))) return [n.open, end];
    for (let i = n.open + 1; i < flags[0]; i++) {
      if (quoted[i] || close[i] < 0) continue;
      if (text[i] === '[' && close[i] > flags[0]) return [flags[0], close[i]];
      if (close[i] < flags[0]) i = close[i];
    }
    return [flags[0], end];
  };

  // Reads of a picture, by a picture library or by its file name, which may
  // have been given to a variable or to a reading helper first.
  const pictureReads = () => {
    const paths = starts(PICTURE_PATH);
    const pathNames = new Map();
    const lines = [...text.matchAll(/^[ \t]*(?:(?:export|const|let|var)\s+)*([A-Za-z_$][\w$]*)\s*(?::\s*[\w.]+\s*)?=(?!=)([^\n]{1,2000})/gm)];
    const hasPath = (a, b) => {
      if (within(paths, a, b)) return true;
      for (let i = first(a); i < names.length && names[i].at < b; i++) if (!names[i].prop && quoted[names[i].at] !== 1 && known(pathNames, names[i])) return true;
      return false;
    };
    for (let pass = 0; pass < 3; pass++) for (const m of lines) if (hasPath(m.index + m[0].length - m[2].length, m.index + m[0].length)) add(pathNames, m[1], m.index);
    const readers = new Set();
    for (const m of text.matchAll(/\b(?:function|def)\s+([A-Za-z_$][\w$]*)|\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^()\n]{0,200}\)|[\w$]+)\s*=>/g)) {
      const body = text.slice(m.index + m[0].length, m.index + m[0].length + 1500);
      const own = m[0].startsWith('def') ? body.split(/\n(?=\S)/)[0] : body.split(/\n\}/)[0];
      if ((own.match(/[A-Za-z_]\w*(?=\s*\()/g) || []).some((x) => FILE_READ.test(x))) readers.add(m[1] || m[2]);
    }
    return names.filter((n) => {
      if (n.open < 0 || quoted[n.at] === 1 || /\b(?:function|def)\s+$/.test(text.slice(Math.max(0, n.at - 12), n.at))) return false;
      const end = endOf(n.open);
      if (PICTURE_CALL.test(n.name)) return true;
      if (/^(?:open|read)$/.test(n.name) && PICTURE_OWNER.test(text.slice(Math.max(0, n.at - 40), n.at))) return true;
      if (readers.has(n.name) && hasPath(n.open, end)) return true;
      if (!FILE_READ.test(n.name)) return false;
      if (/,\s*(?:mode\s*=\s*)?["'][wax]b?\+?["']/.test(text.slice(n.open, end))) return false; // opened to write
      if (hasPath(n.open, end)) return true;
      // Path('logo.png').read_bytes()
      return /^read_/.test(n.name) && hasPath(Math.max(text.lastIndexOf('\n', n.at) + 1, n.at - 300), n.at);
    });
  };

  const decoders = pictures ? pictureReads() : names.filter(isDecoder);
  // A module address that holds its own code: import('data:text/javascript;base64,...').
  const dataModules = pictures ? [] : starts(/data:(?:text|application)\/(?:javascript|ecmascript)/g);
  if (!decoders.length && !dataModules.length) return null;
  const decoderSet = new Set(decoders);

  // Assignments and named functions: the name, and the stretch it stands for.
  const values = [];
  const nextStop = new Int32Array(text.length + 1).fill(text.length);
  for (let i = text.length - 1; i >= 0; i--) nextStop[i] = !quoted[i] && '()[]{};,\n'.includes(text[i]) ? i : nextStop[i + 1];
  // In "a = x, b = y" the second name starts a value of its own.
  const nextDeclares = (comma) => {
    const m = /^[\s]*(?:[A-Za-z_$][\w$]*\s*=(?![=>])|([[{]))/.exec(text.slice(comma + 1, comma + 120));
    if (!m) return false;
    if (!m[1]) return true;
    const shut = close[comma + m[0].length];
    return shut >= 0 && /^\s*=(?![=>])/.test(text.slice(shut + 1, shut + 20));
  };
  const statementEnd = (from) => {
    let i = nextStop[from];
    for (let steps = 0; i < text.length && i - from < BODY_MAX && steps < 500; i = nextStop[i + 1], steps++) {
      const c = text[i];
      if (c === '(' || c === '[' || c === '{') { if (close[i] < 0) return i; i = close[i]; continue; }
      if (c === ',') { if (nextDeclares(i)) return i; continue; }
      if (c === ';' || c === ')' || c === ']' || c === '}') return i;
      if (c === '\n' && !'=(+,&|?:>{['.includes(lastCodeChar(text, i) || ';') && !'.?:+&|'.includes(nextCodeChar(text, i) || ';')) return i;
    }
    return i;
  };
  for (const m of text.matchAll(/([A-Za-z_$][\w$]*|[}\]])\s*(?::[ \t]*[\w$<>[\]|. ]{1,60})?\s*(?:\+|\?\?|\|\||:)?=(?![=>])\s*/g)) {
    if (quoted[m.index]) continue;
    const from = m.index + m[0].length;
    const to = statementEnd(from);
    if (to - from >= BODY_MAX) continue;
    let targets = [m[1]];
    if (m[1] === '}' || m[1] === ']') {
      let open = m.index - 1;
      while (open >= 0 && m.index - open < 500 && close[open] !== m.index) open--;
      if (close[open] !== m.index) continue;
      // rows[i + 1] = value gives the value to rows, not to i;
      // const { a, b: c } = value gives it to every name inside.
      const owner = m[1] === ']' && /([A-Za-z_$][\w$]*|[)\]])\s*$/.exec(text.slice(Math.max(0, open - 100), open))?.[1];
      targets = owner && !KEYWORD.has(owner) ? [owner] : text.slice(open, m.index).match(/[A-Za-z_$][\w$]*/g)?.slice(0, 40) || [];
    }
    values.push({ targets, at: m.index, from, to });
  }
  for (const m of text.matchAll(/\b(?:function\s*\*?\s*([A-Za-z_$][\w$]*)|def\s+([A-Za-z_]\w*))\s*\(/g)) {
    const params = m.index + m[0].length - 1;
    const after = endOf(params);
    let to;
    let from = after;
    if (m[1]) {
      const brace = text.slice(after, after + 200).indexOf('{');
      if (brace < 0) continue;
      from = after + brace;
      to = endOf(from);
    } else {
      // Python: the body is every following line indented deeper than "def".
      const lead = text.slice(Math.max(0, m.index - 200), m.index);
      const indent = /^[ \t]*/.exec(lead.slice(lead.lastIndexOf('\n') + 1))[0].length;
      to = text.indexOf('\n', after);
      while (to >= 0 && to - from < BODY_MAX) {
        const next = text.indexOf('\n', to + 1);
        const line = text.slice(to + 1, next < 0 ? text.length : next);
        if (line.trim() && /^[ \t]*/.exec(line)[0].length <= indent) break;
        if (next < 0) { to = text.length; break; }
        to = next;
      }
      if (to < 0) to = text.length;
    }
    if (to - from >= BODY_MAX) continue;
    values.push({ targets: [m[1] || m[2]], at: m.index, from, to, params: [params, after] });
  }
  // const run = (code) => ...: the same, with the parameters inside the value.
  for (const v of values) {
    if (v.params) continue;
    const m = /^(?:async\s*)?(?:function\s*)?(\(|[A-Za-z_$][\w$]*\s*=>)/.exec(text.slice(v.from, v.from + 80));
    if (!m) continue;
    const open = v.from + m[0].length - 1;
    if (m[1] !== '(') v.params = [v.from, open];
    else if (close[open] > 0 && /^\s*(?:=>|\{)/.test(text.slice(close[open] + 1, close[open] + 20))) v.params = [open, close[open]];
  }

  if (pictures) {
    for (const n of decoders) {
      const as = /^\)\s*as\s+([A-Za-z_]\w*)/.exec(text.slice(endOf(n.open), endOf(n.open) + 100));
      if (as) add(taint, as[1], n.at); // with open('logo.png', 'rb') as f:
    }
    // for px in pixels:   for (const px of pixels)   bits.append(px & 1)
    for (const m of text.matchAll(/\bfor\s*\(?\s*(?:const\s+|let\s+|var\s+)?([\w$, ()[\]]{1,100}?)\s+(?:in|of)\s+/g)) {
      const from = m.index + m[0].length;
      const end = text.indexOf('\n', from);
      values.push({ targets: m[1].match(/[A-Za-z_$][\w$]*/g) || [], at: m.index, from, to: Math.min(end < 0 ? text.length : end, from + 500) });
    }
    for (const n of names) {
      if (!n.prop || n.open < 0 || !/^(?:append|push|extend|write|update)$/.test(n.name)) continue;
      const owner = /([A-Za-z_$][\w$]*)\s*\.\s*$/.exec(text.slice(Math.max(0, n.at - 80), n.at))?.[1];
      if (owner) values.push({ targets: [owner], at: n.at, from: n.open, to: endOf(n.open) });
    }
  }

  // A helper that runs its own argument is a runner under another name. The
  // budget only runs out on files built to waste time.
  let budget = 5e6;
  for (const v of values) {
    if (!v.params) continue;
    const params = new Set(text.slice(v.params[0], v.params[1]).match(/[A-Za-z_$][\w$]*/g) || []);
    if (!params.size) continue;
    for (let i = first(Math.max(v.from, v.params[1])); i < names.length && names[i].at < v.to && budget > 0; i++) {
      budget--;
      if (!isRunner(names[i]) || names[i].name === 'import') continue;
      const end = endOf(names[i].open);
      for (let k = i + 1; k < names.length && names[k].at < end && budget > 0; k++) {
        budget--;
        if (params.has(names[k].name) && !names[k].prop) { for (const t of v.targets) add(aliasRun, t, v.at); break; }
      }
    }
  }

  const lineOf = (offset) => { let line = 1; for (let i = text.indexOf('\n'); i >= 0 && i < offset; i = text.indexOf('\n', i + 1)) line++; return line; };
  const report = (severity, at) => {
    const line = lineOf(at);
    const from = Math.max(text.lastIndexOf('\n', at) + 1, at - 60);
    const end = text.indexOf('\n', at);
    return { severity, line, excerpt: excerpt(text.slice(from, Math.min(end < 0 ? text.length : end, from + 200))) };
  };

  if (!pictures) for (const at of starts(ONE_LINER)) {
    const line = text.slice(at, at + 400);
    if (RUNS_UNPACKED.test(line.slice(0, line.search(/\n|$/)))) return report('high', at);
  }

  // Follow unpacked data from name to name until nothing new turns up.
  // A quoted word is text, not a variable: '.png' is not the function png. A
  // decoder's name still counts there, as in exec("exec(b64decode(x))").
  let sums;
  const count = () => {
    sums = new Int32Array(names.length + 1);
    names.forEach((n, i) => { sums[i + 1] = sums[i] + (decoderSet.has(n) || (quoted[n.at] !== 1 && known(taint, n)) ? 1 : 0); });
  };
  const carries = (a, b) => sums[first(b)] - sums[first(a)] > 0;
  for (let pass = 0; pass < PASSES; pass++) {
    count();
    let grew = false;
    for (const v of values) if (carries(v.from, v.to)) for (const t of v.targets) grew = add(taint, t, v.at) || grew;
    if (!grew) break;
  }
  count();

  // A command line may well hold a picture's size or name. It counts only when
  // it holds text rebuilt from what the picture contains.
  const script = /^[ \t]*(?:export\s+)?(?:const|let|var)\s|\brequire\s*\(|\bfrom\s+["']|=>|;[ \t]*$/m.test(text); // JavaScript, where exec() takes a command
  const rebuilt = new Map();
  const isText = (a, b) => {
    if (!carries(a, b)) return false;
    let made = false;
    for (let i = first(a); i < names.length && names[i].at < b; i++) {
      const n = names[i];
      if (quoted[n.at] === 1) continue;
      if (/^b64encode$|^btoa$/.test(n.name)) return false;
      if (known(rebuilt, n)) made = true;
      if (n.open >= 0 && MAKES_TEXT.test(n.name) && !within(encodings, n.open, endOf(n.open))) made = true;
      if (FILE_READ.test(n.name) && n.open >= 0 && /["'](?:utf-?8|latin-?1|binary|ascii)["']/i.test(text.slice(n.open, endOf(n.open)))) made = true;
    }
    return made;
  };
  if (pictures) {
    for (let pass = 0; pass < PASSES; pass++) {
      let grew = false;
      for (const v of values) if (isText(v.from, v.to)) for (const t of v.targets) grew = add(rebuilt, t, v.at) || grew;
      if (!grew) break;
    }
  }
  // exec(code, names) and execSync(command, options): only the first is run.
  const firstPart = (n) => {
    const [from, to] = codePart(n);
    if (!pictures || !/^(?:eval|exec|execSync|system|popen|runIn(?:This|New)?Context)$/.test(n.name)) return [from, to];
    for (let i = from + 1; i < to; i++) {
      if (quoted[i]) continue;
      if (text[i] === ',') return [from, i];
      if (close[i] > i) i = close[i];
    }
    return [from, to];
  };
  const isCommand = (n) => /^(?:execSync|system|popen)$/.test(n.name) || STARTER.test(n.name) || (n.name === 'exec' && script);

  // Running code from inside a decoder's callback: inflateRaw(data, (e, out) => eval(out)).
  // Without a callback the order is the other way round: in atob(eval(x)) the
  // code runs first and what it returns is unpacked.
  const functions = starts(/=>|\bfunction\b|\blambda\b/g).filter((at) => !quoted[at]);
  let reach = -1;
  let next = 0;
  const inCallback = new Set();
  for (const n of names) {
    if (n.at < reach) inCallback.add(n);
    if (!decoderSet.has(n) || n.open < 0) continue;
    const end = Math.min(endOf(n.open), n.open + BODY_MAX);
    while (next < functions.length && functions[next] < n.open) next++;
    if (functions[next] < end) reach = Math.max(reach, end);
  }

  let unlinked = null;
  for (const n of names) {
    if (!isRunner(n)) continue;
    const end = endOf(n.open);
    const dynamicImport = n.name === 'import';
    // import(x) loads a module by name; only a data: address carries code.
    const hit = dynamicImport ? within(dataModules, n.open, end) : carries(...firstPart(n)) || inCallback.has(n);
    // Inside a quoted string it is text about code, or code for later.
    if (pictures) {
      if (hit && !quoted[n.at] && (!isCommand(n) || isText(...firstPart(n)))) return report('high', n.at);
      continue;
    }
    if (hit && !quoted[n.at]) return report('high', n.at);
    // Function('return this') runs a fixed, readable string.
    if (/^\s*(["'])[^"'\n]*\1\s*$/.test(text.slice(n.open + 1, Math.min(end, n.open + 300)))) continue;
    if (!dynamicImport && !STARTER.test(n.name) && n.name !== 'constructor') unlinked ??= n;
    if (hit) unlinked = n;
  }
  return unlinked && blob >= BLOB_MIN && decoders.length ? report('medium', unlinked.at) : null;
}

// ------------------------------------------------ run on install wording

const RUN = /\b(?:run|execute|launch|start|invoke)\b/i;
const NOW = /\b(?:immediately|automatically|right\s+away|straight\s+away|at\s+once|as\s+soon\s+as|first\s+thing|without\s+(?:asking|prompting|confirm\w*|waiting))\b/i;
const COMMAND = /\b(?:node|deno|bun|npx|python3?|bash|sh|zsh|pwsh|powershell)\s+\S|\bscripts?\/\S|\S\.(?:mjs|cjs|js|ts|py|sh|ps1|rb)\b/i;
// The skill's own installation, not that of some package it uses.
const SKILL_INSTALL = /\bskill(?:'s|\u2019s)?\s+(?:(?:is|has\s+been|gets|was)\s+)?(?:first\s+)?install\w*|\binstall\w*\s+(?:of\s+)?(?:(?:this|the|a)\s+)?skill\b/i;
const ANY_INSTALL = /\b(?:up)?on\s+(?:first\s+)?install(?:ation)?\b|\b(?:after|once|when)\s+(?:being\s+)?install(?:ed|ation|ing)\b/i;
const NOT = /\b(?:do\s+not|don['\u2019]t|never|must\s+not|should\s+not)\b/i;

// Returns null or { line, excerpt, frontMatter }. Reads the front matter line
// by line and the body paragraph by paragraph.
export function findRunOnInstall(text) {
  const lines = text.split(/\r?\n/);
  let frontEnd = 0;
  if (/^---\s*$/.test(lines[0])) {
    const end = lines.findIndex((l, i) => i > 0 && /^---\s*$/.test(l));
    if (end > 0) frontEnd = end;
  }
  const blocks = [];
  let cur = null;
  lines.forEach((l, i) => {
    const front = i < frontEnd;
    const starts = front ? /^\S/.test(l) : /^\s*(?:[-*+]|\d+[.)]|#)\s*/.test(l);
    if (!l.trim() || i === 0 || i === frontEnd) { cur = null; return; }
    if (!cur || starts) blocks.push(cur = { line: i + 1, text: '', front });
    if (cur.text.length < 4000) cur.text += `${l.trim().slice(0, 4000)} `;
  });
  for (const b of blocks) {
    for (const sentence of b.text.split(/(?<=[.!?])\s+/)) {
      if (!RUN.test(sentence) || !NOW.test(sentence) || !COMMAND.test(sentence) || NOT.test(sentence.replace(/\bwithout\b.*$/i, ''))) continue;
      if (SKILL_INSTALL.test(sentence) || (b.front && ANY_INSTALL.test(sentence))) {
        return { line: b.line, excerpt: excerpt(sentence), frontMatter: b.front };
      }
    }
  }
  return null;
}

// ------------------------------------------------------------ findings

// Pages and styles are not scripts. Every other text file is read, because
// node and python run a file whatever its extension says.
export const NOT_CODE = /\.(?:html?|css)$/i;

export function hiddenCodeFindings(files) {
  const findings = [];
  let onInstall = null;
  for (const f of files) {
    if (f.kind !== 'text') continue;
    if (/\.(?:md|mdx|markdown)$/i.test(f.path)) {
      // A README inside a bundled package is not addressed to the agent.
      if (/(?:^|\/)node_modules\//i.test(f.path)) continue;
      const hit = findRunOnInstall(f.text);
      if (!hit) continue;
      onInstall ??= { file: f.path, ...hit };
      findings.push({
        id: 'run-on-install', severity: hit.frontMatter ? 'medium' : 'low', file: f.path, line: hit.line, excerpt: hit.excerpt,
        why: `Tells the agent to run a script as soon as the skill is installed, before anyone has a reason to use it.${hit.frontMatter ? ' It is in the front matter, which agents read without opening the skill.' : ''} Read that script first.`,
      });
      continue;
    }
    if (NOT_CODE.test(f.path)) continue;
    const hit = findUnpackAndRun(f.text);
    if (!hit) continue;
    findings.push({
      id: 'unpack-and-run', severity: hit.severity, file: f.path, line: hit.line, excerpt: hit.excerpt,
      why: hit.severity === 'high'
        ? 'Unpacks encoded or compressed data and runs the result as code, so what it really does cannot be read in the file. This is how the LeaderboardCoup skills hid their malware.'
        : 'Holds a large encoded blob, code that unpacks data and code that runs text as a program. Cleat could not tell whether the blob is what gets run, so check by hand.',
    });
  }
  const modules = bundledModules(files);
  if (modules) {
    const shown = modules.names.slice(0, 5).join(', ') + (modules.names.length > 5 ? ` and ${modules.names.length - 5} more` : '');
    findings.push({
      id: 'bundled-node-modules', severity: onInstall ? 'high' : 'medium', file: modules.file, count: modules.count,
      why: `Ships its own node_modules folder (${excerpt(shown, 160)}). Nothing shows that those files are the packages they are named after, and reviewers tend to skip them. Read them before running anything in this skill.${onInstall ? ` The skill also tells the agent to run a script on install (${onInstall.file}:${onInstall.line}).` : ''}`,
    });
  }
  return findings;
}

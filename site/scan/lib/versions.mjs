// Does a declared version range allow a given version? Used to tell "a new
// version was published" apart from "the skill will now install it".
//
// Deliberately small: it reads the common npm range forms (^, ~, x-ranges,
// partial versions, comparators, ||) and PyPI specifiers (==, !=, >=, <=, >,
// <, ~=, == with .*). Anything else returns null, meaning "cannot tell", and
// the caller keeps its stricter wording. Prerelease tags are ignored.

const parse = (v) => {
  const m = String(v ?? '').trim().replace(/^[v=]+/, '').match(/^(\d+)(?:\.(\d+|[x*]))?(?:\.(\d+|[x*]))?(?:\.(\d+))?(?:[-+._a-z].*)?$/i);
  if (!m) return null;
  const part = (x) => (x === undefined || /^[x*]$/i.test(x) ? null : Number(x));
  return [Number(m[1]), part(m[2]), part(m[3]), part(m[4]) ?? 0];
};

const cmp = (a, b) => {
  for (let i = 0; i < 4; i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
};

// For a partial version, the first version it no longer covers:
// 1 -> 2.0.0, 1.2 -> 1.3.0. Null for a full version.
function bumpPartial(p) {
  if (p[1] === null) return [p[0] + 1, 0, 0, 0];
  if (p[2] === null) return [p[0], p[1] + 1, 0, 0];
  return null;
}

function npmComparator(c, v) {
  const m = c.match(/^(\^|~>?|>=|<=|>|<|=)?\s*(.+)$/);
  if (!m) return null;
  const [, op = '', rest] = m;
  const p = parse(rest);
  if (!p) return null;
  const lo = p.map((x) => x ?? 0);
  if (op === '^') {
    const hi = p[0] > 0 || p[1] === null ? [p[0] + 1, 0, 0, 0]
      : p[1] > 0 || p[2] === null ? [0, p[1] + 1, 0, 0]
        : [0, 0, p[2] + 1, 0];
    return cmp(v, lo) >= 0 && cmp(v, hi) < 0;
  }
  if (op.startsWith('~')) {
    const hi = p[1] === null ? [p[0] + 1, 0, 0, 0] : [p[0], p[1] + 1, 0, 0];
    return cmp(v, lo) >= 0 && cmp(v, hi) < 0;
  }
  if (op === '>=') return cmp(v, lo) >= 0;
  if (op === '>') { const b = bumpPartial(p); return b ? cmp(v, b) >= 0 : cmp(v, lo) > 0; }
  if (op === '<') return cmp(v, lo) < 0;
  if (op === '<=') { const b = bumpPartial(p); return b ? cmp(v, b) < 0 : cmp(v, lo) <= 0; }
  // Exact or partial: 1.2.3, 1.2, 1.x
  const hi = bumpPartial(p);
  return hi ? cmp(v, lo) >= 0 && cmp(v, hi) < 0 : cmp(v, lo) === 0;
}

export function npmAllows(range, version) {
  const v = parse(version);
  const r = String(range ?? '').trim();
  if (!v || !r || r === '*' || r === 'latest' || /^[a-z]/i.test(r) && !/^v\d/i.test(r)) return null;
  if (/\s-\s/.test(r)) return null; // hyphen ranges: not handled
  const sets = r.split('||').map((s) => s.trim().replace(/(\^|~>?|>=|<=|>|<|=)\s+/g, '$1').split(/\s+/).filter(Boolean));
  let unknown = false;
  for (const set of sets) {
    const results = set.map((c) => npmComparator(c, v));
    if (results.includes(null)) { unknown = true; continue; }
    if (results.every(Boolean)) return true;
  }
  return unknown ? null : false;
}

function pypiClause(c, v) {
  const m = c.trim().match(/^(~=|===|==|!=|>=|<=|>|<)\s*(\S+)$/);
  if (!m) return null;
  const [, op, raw] = m;
  if (op === '===') return null;
  if (/\.\*$/.test(raw) && (op === '==' || op === '!=')) {
    const p = parse(raw.replace(/\.\*$/, ''));
    if (!p) return null;
    const given = raw.replace(/\.\*$/, '').split('.').length;
    const match = p.slice(0, given).every((x, i) => (v[i] ?? 0) === (x ?? 0));
    return op === '==' ? match : !match;
  }
  const p = parse(raw);
  if (!p) return null;
  const lo = p.map((x) => x ?? 0);
  switch (op) {
    case '==': return cmp(v, lo) === 0;
    case '!=': return cmp(v, lo) !== 0;
    case '>=': return cmp(v, lo) >= 0;
    case '<=': return cmp(v, lo) <= 0;
    case '>': return cmp(v, lo) > 0;
    case '<': return cmp(v, lo) < 0;
    case '~=': {
      const n = raw.split('.').length;
      if (n < 2) return null;
      const hi = [...lo];
      hi[n - 2] += 1;
      for (let i = n - 1; i < 4; i++) hi[i] = 0;
      return cmp(v, lo) >= 0 && cmp(v, hi) < 0;
    }
    default: return null;
  }
}

export function pypiAllows(spec, version) {
  const v = parse(version);
  const s = String(spec ?? '').trim();
  if (!v || !s) return null;
  const results = s.split(',').map((c) => pypiClause(c, v));
  if (results.includes(null)) return null;
  return results.every(Boolean);
}

// The range part of a recorded spec: "foo@^1.0.0" -> "^1.0.0",
// "@scope/foo@~2" -> "~2", "requests>=2,<3" -> ">=2,<3". Empty when the
// spec names the package with no version.
export function rangeOf(ecosystem, spec) {
  const s = String(spec ?? '').trim();
  if (ecosystem === 'npm') {
    const at = s.lastIndexOf('@');
    return at > 0 ? s.slice(at + 1) : '';
  }
  if (ecosystem === 'pypi') {
    return s.replace(/^[A-Za-z0-9][A-Za-z0-9._-]*(\[[^\]]*\])?\s*/, '').replace(/;.*$/, '').replace(/^\(|\)$/g, '').trim();
  }
  return '';
}

// true: every spec the skill uses allows `version`, or one names no version.
// false: no spec allows it. null: cannot tell.
export function specsAllow(ecosystem, specs, version) {
  const check = ecosystem === 'npm' ? npmAllows : ecosystem === 'pypi' ? pypiAllows : null;
  if (!check || !Array.isArray(specs) || !specs.length) return null;
  const results = specs.map((s) => {
    const range = rangeOf(ecosystem, s);
    return range ? check(range, version) : true;
  });
  if (results.some((r) => r === true)) return true;
  if (results.every((r) => r === false)) return false;
  return null;
}

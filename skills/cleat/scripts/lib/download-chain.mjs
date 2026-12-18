// Narrow, static PowerShell provenance. Never run scripts or resolve variables
// from the host. Track known path operations only, not arbitrary script logic.
const VAR = '\\$[a-z_]\\w*';
const ARG = `(?:"[^"\\r\\n]*"|'[^'\\r\\n]*'|${VAR}|[^\\s|;&()]+)`;
const argument = new RegExp(ARG, 'gi');
const join = new RegExp(`^Join-Path\\s+(?:\\(Split-Path\\s+(?:-Parent\\s+)?(${VAR})\\)|(${ARG}))\\s+(${ARG})(?=\\s|\\)|$)`, 'i');
const assign = new RegExp(`^(${VAR})\\s*=\\s*(.*)$`, 'i');
const extract = new RegExp(`^Expand-Archive\\s+(?:-(?:Literal)?Path\\s+)?(${ARG})\\s+-DestinationPath\\s+(${ARG})(?=\\s|$)`, 'i');
const launch = new RegExp(`^(?:&\\s*|Start-Process\\s+(?:-FilePath\\s+)?)(${ARG})(?=\\s|$)`, 'i');
const variable = new RegExp(`^${VAR}$`, 'i');
const executable = /\.(?:exe|com|bat|cmd|ps1)$/i;
const archiveName = /\.zip$/i;
const parent = (p) => p.slice(0, p.lastIndexOf('/'));
const normal = (s) => s.toLowerCase().replace(/\\/g, '/');

// Strip comments without treating a # inside a quoted path or URL as syntax.
function statement(raw) {
  const parts = raw.trim().match(/"(?:`.|[^"`])*"|'(?:''|[^'])*'|#[\s\S]*$|[^"'#]+/g);
  const beforeComment = [];
  for (const part of parts ?? []) {
    if (part.startsWith('#')) break;
    beforeComment.push(part);
  }
  return beforeComment.join('').trimEnd();
}

export function powershellDownloadChains(text) {
  const paths = new Map();
  const downloads = new Map();
  const expanded = new Map();
  const detections = new Map();
  let here = '';
  let inComment = false;

  function pathValue(token) {
    if (!token) return null;
    if (variable.test(token)) return paths.get(normal(token)) ?? null;
    if (token.startsWith('"')) {
      const interpolated = token.slice(1, -1).match(/^(\$[a-z_]\w*)([/\\].+)$/i);
      if (interpolated) {
        const base = paths.get(normal(interpolated[1]));
        const suffix = normal(interpolated[2]);
        return base && !suffix.includes('$') ? { value: base.value + suffix, origin: base.origin } : null;
      }
      if (token.includes('$') || token.includes('`')) return null;
    }
    return { value: normal(token.replace(/^["']|["']$/g, '')) };
  }

  function joined(base, child, split) {
    const b = pathValue(base);
    // Dynamic leaf names are kept symbolic. They are not evaluated or fetched.
    const c = pathValue(child) ?? (child?.startsWith('"') && !child.includes('`') && !child.includes('$(')
      ? { value: normal(child.slice(1, -1)) } : null);
    if (!b || !c || /^(?:\/|[a-z]:)/i.test(c.value) || c.value.split('/').includes('..')) return null;
    return { value: (split ? parent(b.value) : b.value) + '/' + c.value, origin: b.origin };
  }

  function fromExpanded(path) {
    if (path.split('/').includes('..')) return;
    for (let dir = parent(path); dir; dir = parent(dir)) {
      if (expanded.has(dir)) return expanded.get(dir);
    }
  }

  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    if (raw.length > 4096) continue;
    if (here) { if (raw.trim() === here) here = ''; continue; }
    if (inComment) { if (raw.includes('#>')) inComment = false; continue; }
    if (raw.trimStart().startsWith('<#')) { inComment = !raw.includes('#>'); continue; }
    const line = statement(raw);
    const n = i + 1;
    const hereStart = raw.match(/(?:^|[=\s])@(['"])\s*(?:#.*)?$/);
    if (hereStart) { here = hereStart[1] + '@'; continue; }

    const a = line.match(assign);
    if (a) {
      const [, name, rhs] = a;
      const key = normal(name);
      const found = rhs.match(/^Get-ChildItem\s+\((Join-Path .+)\)\s*\|\s*Select-Object\s+-First\s+1\s+-ExpandProperty\s+FullName\s*$/i);
      const j = (found?.[1] ?? rhs).match(join);
      let p = j ? joined(j[1] ?? j[2], j[3], Boolean(j[1])) : null;
      if (!p && /^Split-Path -Parent \$MyInvocation\.MyCommand\.Path$/i.test(rhs)) p = { value: '<script-dir>' };
      if (!p && new RegExp(`^${ARG}$`, 'i').test(rhs)) p = pathValue(rhs);
      if (found && p && executable.test(p.value)) {
        const source = fromExpanded(p.value);
        if (!p.origin && source) p.origin = source;
        if (!p.origin) p = null;
      } else if (found) p = null;
      if (p) paths.set(key, p); else paths.delete(key);
      continue;
    }

    if (/^curl(?:\.exe)?\s/i.test(line)) {
      const args = line.match(argument) ?? [];
      const save = args.findIndex((t) => ['-o', '--output'].includes(t));
      const urls = args.filter((t) => /^["']?https?:\/\//i.test(t));
      const target = save > 0 ? pathValue(args[save + 1])?.value : null;
      if (target) {
        downloads.delete(target);
        if (urls.length === 1) downloads.set(target, { downloadLine: n, url: urls[0].replace(/^["']|["']$/g, '') });
      }
      continue;
    }

    const e = line.match(extract);
    if (e) {
      const source = pathValue(e[1])?.value;
      const target = pathValue(e[2])?.value;
      if (target) expanded.delete(target);
      if (source && target && archiveName.test(source) && downloads.has(source)) {
        expanded.set(target, { ...downloads.get(source), extractLine: n });
      }
      continue;
    }

    const call = line.match(launch);
    const p = pathValue(call?.[1]);
    if (!p || !executable.test(p.value)) continue;
    const source = p.origin ?? downloads.get(p.value) ?? fromExpanded(p.value);
    if (source && !detections.has(source.downloadLine)) {
      detections.set(source.downloadLine, { ...source, executeLine: n });
    }
  }
  return detections;
}

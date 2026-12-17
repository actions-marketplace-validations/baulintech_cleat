// Browser stand-in for node:path (POSIX only), for the Cleat scan page.
export const sep = '/';
function norm(p) {
  const out = [];
  for (const part of p.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop(); else out.push(part);
  }
  return '/' + out.join('/');
}
export const join = (...parts) => norm(parts.join('/'));
export const resolve = (...parts) => norm(parts.join('/'));
export const basename = (p) => norm(p).split('/').pop();
export const dirname = (p) => norm(p).split('/').slice(0, -1).join('/') || '/';
export function relative(from, to) {
  const a = norm(from).split('/').filter(Boolean);
  const b = norm(to).split('/').filter(Boolean);
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/');
}
export default { sep, join, resolve, basename, dirname, relative };

// Browser stand-in for node:net: only isIP is used by the offline scan.
const V4 = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
function isV6(s) {
  if (!/^[0-9a-f:.]+$/i.test(s) || !s.includes(':')) return false;
  try { new URL(`http://[${s}]/`); return true; } catch { return false; }
}
export const isIP = (s) => (V4.test(s) ? 4 : isV6(String(s)) ? 6 : 0);
export default { isIP, get BlockList() { return BlockList; } };
// The fetcher's private-address list is built when it loads, but never
// consulted: the browser scan makes no requests.
export class BlockList {
  addSubnet() {}
  addAddress() {}
  check() { throw new Error('The browser scan is offline: it makes no network requests.'); }
}

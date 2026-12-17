// Browser stand-in for node:http, node:https and node:dns. The scan page runs
// Cleat offline, so nothing here is ever called; if it were, it would fail.
const refuse = () => { throw new Error('The browser scan is offline: it makes no network requests.'); };
export const request = refuse;
export const get = refuse;
export const lookup = refuse;
export const promises = { lookup: refuse };
export default { request, get, lookup, promises };

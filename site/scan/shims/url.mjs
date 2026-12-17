// Browser stand-in for node:url.
export const fileURLToPath = (u) => new URL(u).pathname;
export default { fileURLToPath };

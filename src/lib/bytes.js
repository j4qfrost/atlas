// Text ↔ bytes ↔ base64, for code that runs in the browser AND in node (plain ESM + JSDoc like
// merge.js, so the scripts/ CLIs import it without a transpile step). Server-only code that
// already holds a Buffer can keep `buf.toString('base64url')`; reach for these when the same
// code must also run client-side, or when you'd otherwise hand-roll the atob/btoa dance.

const encoder = new TextEncoder();

/** @param {string} s */
export const utf8 = (s) => encoder.encode(s);

/**
 * @param {Uint8Array} bytes
 * @param {{ fatal?: boolean }} [opts] `fatal`: throw on malformed UTF-8 instead of substituting U+FFFD
 */
export const fromUtf8 = (bytes, { fatal = false } = {}) =>
  new TextDecoder('utf-8', { fatal }).decode(bytes);

/**
 * Standard base64 (or unpadded base64url with `{ url: true }`). A string is UTF-8 encoded first.
 * @param {Uint8Array | string} data
 * @param {{ url?: boolean }} [opts]
 */
export function toBase64(data, { url = false } = {}) {
  const bytes = typeof data === 'string' ? utf8(data) : data;
  let bin = '';
  // chunked: spreading a large array into fromCharCode overflows the call stack
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  const b64 = btoa(bin);
  return url ? b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : b64;
}

/**
 * Decode base64 or base64url (padding optional). Throws on characters outside either alphabet.
 * @param {string} s
 */
export const fromBase64 = (s) =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

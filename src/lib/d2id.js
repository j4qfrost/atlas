// d2's SVG element ids. d2 tags every shape/edge group with `class="<base64 of its absolute id>"`,
// HTML-escaping the id first:
//   grp.inner           → <g class="Z3JwLmlubmVy">
//   (x -> grp.inner)[0] → <g class="KHggLSZndDsgZ3JwLmlubmVyKVswXQ==">
// One codec for the browser (studio, viewer) and node (untangle, explain tests).

import { fromBase64, fromUtf8, toBase64 } from './bytes.js';

/** @type {Record<string, string>} */
const ENTITIES = { '&gt;': '>', '&lt;': '<', '&amp;': '&', '&quot;': '"', '&#39;': "'" };

/**
 * A d2 SVG class token's element id, or null for anything else (d2's structural classes like
 * `shape`, `fill-N1`). Only canonical base64 of printable UTF-8 counts as an id.
 * @param {string} cls
 * @returns {string | null}
 */
export function decodeId(cls) {
  if (cls.length < 2 || !/^[A-Za-z0-9+/]+={0,2}$/.test(cls)) return null;
  try {
    const bytes = fromBase64(cls);
    if (toBase64(bytes) !== cls) return null;
    const s = fromUtf8(bytes, { fatal: true });
    if (!/^[\x20-\x7e -￿]+$/.test(s)) return null;
    return s.replace(/&(gt|lt|amp|quot|#39);/g, (m) => ENTITIES[m] ?? m);
  } catch {
    return null;
  }
}

/**
 * Encode an id the way d2 names its SVG groups (HTML-escape, then base64).
 * @param {string} id
 */
export const encodeId = (id) =>
  toBase64(id.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'));

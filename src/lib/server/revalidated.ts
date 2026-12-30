// Responses whose visibility can change at any moment (diagrams, social cards): a project that goes
// private must not live on in a cache. `private` keeps them out of Cloudflare's cache, so there is
// nothing there to purge; `no-cache` makes browsers ask every time, and the ETag turns an unchanged
// answer into an empty 304. A plain `max-age` doesn't work here: Cloudflare raises it to the zone's
// browser TTL (4 hours).

import { sha256 } from './fsx.js';

const tag = (s: string) => s.trim().replace(/^W\//, ''); // Cloudflare weakens ETags when it compresses

export function revalidated(
  request: Request,
  body: string | ArrayBuffer,
  headers: Record<string, string>
): Response {
  const etag = `"${sha256(typeof body === 'string' ? body : new Uint8Array(body)).slice(0, 32)}"`;
  const cache = { 'cache-control': 'private, no-cache', etag };
  const known = (request.headers.get('if-none-match') ?? '').split(',').map(tag);
  if (known.includes(etag)) return new Response(null, { status: 304, headers: cache });
  return new Response(body, { headers: { ...headers, ...cache } });
}

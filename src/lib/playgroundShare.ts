// Share links for the D2 playground: the source travels in the URL fragment (`#d2=…`), which
// browsers never send to the server — atlas stores nothing and never sees a shared diagram.
// deflate-raw + base64url keeps typical diagrams to a few hundred characters.

import { fromBase64, fromUtf8, toBase64, utf8 } from './bytes.js';

export const MAX_SOURCE = 64 * 1024;

/** Run `bytes` through a (de)compression stream, aborting once the output passes `limit`. */
async function pipe(
  bytes: Uint8Array,
  stream: CompressionStream | DecompressionStream,
  limit = Number.POSITIVE_INFINITY
): Promise<Uint8Array | null> {
  const source = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(bytes);
      c.close();
    }
  });
  const reader = source.pipeThrough(stream as TransformStream<Uint8Array, Uint8Array>).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      // a share link that inflates past the cap (a decompression bomb) is just refused
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

export async function encodeShare(source: string): Promise<string> {
  const packed = await pipe(utf8(source), new CompressionStream('deflate-raw'));
  return toBase64(packed as Uint8Array, { url: true });
}

/** The source in a `#d2=` fragment, or null when absent / malformed / oversized. */
export async function decodeShare(hash: string): Promise<string | null> {
  const m = /^#?d2=([A-Za-z0-9_-]{1,200000})$/.exec(hash);
  if (!m) return null;
  try {
    const bytes = await pipe(fromBase64(m[1]), new DecompressionStream('deflate-raw'), MAX_SOURCE);
    if (!bytes) return null;
    return fromUtf8(bytes, { fatal: true });
  } catch {
    return null;
  }
}

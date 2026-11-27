// Share links for the D2 playground: the source travels in the URL fragment (`#d2=…`), which
// browsers never send to the server — atlas stores nothing and never sees a shared diagram.
// deflate-raw + base64url keeps typical diagrams to a few hundred characters.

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

function toB64Url(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const fromB64Url = (s: string) =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export async function encodeShare(source: string): Promise<string> {
  const packed = await pipe(new TextEncoder().encode(source), new CompressionStream('deflate-raw'));
  return toB64Url(packed as Uint8Array);
}

/** The source in a `#d2=` fragment, or null when absent / malformed / oversized. */
export async function decodeShare(hash: string): Promise<string | null> {
  const m = /^#?d2=([A-Za-z0-9_-]{1,200000})$/.exec(hash);
  if (!m) return null;
  try {
    const bytes = await pipe(fromB64Url(m[1]), new DecompressionStream('deflate-raw'), MAX_SOURCE);
    if (!bytes) return null;
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

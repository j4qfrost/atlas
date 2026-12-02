// Share links for the D2 playground: the source travels in the URL fragment (`#d2=…`), which
// browsers never send to the server — atlas stores nothing and never sees a shared diagram.
// deflate-raw + base64url keeps typical diagrams to a few hundred characters.

export const MAX_SOURCE = 64 * 1024;

export async function encodeShare(source: string): Promise<string> {
  const deflated = new Response(source).body?.pipeThrough(new CompressionStream('deflate-raw'));
  const packed = new Uint8Array(await new Response(deflated).arrayBuffer());
  let bin = '';
  // chunked: spreading a large array into fromCharCode overflows the call stack
  for (let i = 0; i < packed.length; i += 0x8000) {
    bin += String.fromCharCode(...packed.subarray(i, i + 0x8000));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The source in a `#d2=` fragment, or null when absent / malformed / oversized. */
export async function decodeShare(hash: string): Promise<string | null> {
  const m = /^#?d2=([A-Za-z0-9_-]{1,200000})$/.exec(hash);
  if (!m) return null;
  try {
    const packed = Uint8Array.from(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')), (c) =>
      c.charCodeAt(0)
    );
    const reader = new Response(packed).body
      ?.pipeThrough(new DecompressionStream('deflate-raw'))
      .getReader();
    if (!reader) return null;
    const utf8 = new TextDecoder('utf-8', { fatal: true });
    let out = '';
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return out + utf8.decode();
      size += value.length;
      if (size > MAX_SOURCE) {
        // a share link that inflates past the cap (a decompression bomb) is just refused
        await reader.cancel();
        return null;
      }
      out += utf8.decode(value, { stream: true });
    }
  } catch {
    return null;
  }
}

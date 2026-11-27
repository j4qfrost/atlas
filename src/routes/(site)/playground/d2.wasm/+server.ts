import { pickEncoding, playgroundAssets } from '$lib/server/playground';
import { error } from '@sveltejs/kit';
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';

// The pinned D2 wasm for the in-browser playground (verified in playground.ts). Fetched with CORS
// by the sandboxed renderer frame, whose origin is opaque — hence ACAO * and CORP cross-origin.
// A public, static, content-addressed file: `?v=<hash>` makes it safe to cache forever.
export const GET = async ({ request }) => {
  const a = await playgroundAssets();
  if (!a) throw error(404, 'Not found');
  const headers: Record<string, string> = {
    'content-type': 'application/wasm',
    'cache-control': 'public, max-age=31536000, immutable',
    'access-control-allow-origin': '*',
    'cross-origin-resource-policy': 'cross-origin',
    vary: 'accept-encoding'
  };
  const enc = pickEncoding(request.headers.get('accept-encoding'), a);
  if (enc) {
    const body = enc === 'br' ? a.br : a.gz;
    headers['content-encoding'] = enc;
    return new Response(new Uint8Array(body as Buffer), { headers });
  }
  return new Response(Readable.toWeb(createReadStream(a.rawPath)) as ReadableStream, { headers });
};

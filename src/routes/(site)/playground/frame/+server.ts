import { frameDocument, playgroundAssets } from '$lib/server/playground';
import { error } from '@sveltejs/kit';

// The sandboxed renderer document (see playground.ts). Its CSP + `sandbox allow-scripts` come
// with the response itself, so it is sandboxed even if opened directly; only atlas may frame it.
export const GET = async ({ url }) => {
  const a = await playgroundAssets();
  if (!a) throw error(404, 'Not found');
  const { html, csp } = frameDocument(
    url.origin,
    `${url.origin}/playground/d2.wasm?v=${a.tag}`,
    a.wasmExec
  );
  return new Response(html, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': csp,
      'x-frame-options': 'SAMEORIGIN',
      'cache-control': 'no-store'
    }
  });
};

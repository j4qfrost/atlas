// CSRF for every state-changing request, applied once in hooks.server.ts. SvelteKit's own check
// only covers form posts; the studio, explain and search endpoints take JSON fetches.
//
// A browser always says where a request comes from: `Sec-Fetch-Site` (modern browsers) and/or
// `Origin` (every browser, on any non-GET). Refuse when either says another site. Compare HOSTS,
// not full origins: adapter-node assumes https unless ORIGIN is set, so a plain-http instance
// (snowman behind tailscale serve) would otherwise refuse its own editor. A request with neither
// header isn't from a browser, so it carries no victim's cookies to ride — let it through; the
// route's own auth decides. An opaque `Origin: null` (sandboxed frame, data: URL) is refused.

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/** True when a state-changing request was made by another site (refuse it). */
export function isCrossSiteWrite(request: Request, url: URL): boolean {
  if (SAFE.has(request.method)) return false;
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') return true;
  const origin = request.headers.get('origin');
  if (origin === null) return false;
  try {
    return new URL(origin).host !== url.host;
  } catch {
    return true;
  }
}

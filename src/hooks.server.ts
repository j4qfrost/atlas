// Global request gate.
//
// 0. CSRF: a state-changing request from another site is refused before anything else
//    (sameOrigin.ts) — one rule for every POST/PUT/DELETE, so a new write route is covered.
// 1. Optional HTTP Basic Auth (ATLAS_BASIC_PASSWORD) — a shared password in front of everything
//    except the public share cards. Unchanged.
// 2. OAuth mode (ATLAS_AUTH_SECRET set): ONE instance serves every audience. The viewer is
//    resolved per request (viewer.ts): anonymous → the public portfolio; a Forgejo account →
//    whatever Forgejo grants it (owned / collaborator / org-team repos, re-checked every
//    ATLAS_ACCESS_TTL seconds); an ATLAS_AUTH_ALLOW account → site admin. Without a secret the
//    instance keeps the old per-process ATLAS_VIEW behavior.

import { checkBasicAuth } from '$lib/server/auth';
import { isCrossSiteWrite } from '$lib/server/sameOrigin';
import { currentView, refreshVisibility } from '$lib/server/data';
import { Access } from '$lib/server/access';
import { authEnabled } from '$lib/server/oauth';
import { requestContext } from '$lib/server/requestView';
import { studioCheckoutFor } from '$lib/server/studioRoot';
import { applySecurityHeaders } from '$lib/server/securityHeaders';
import { resolveViewer, userKey } from '$lib/server/viewer';
import type { Handle } from '@sveltejs/kit';

/**
 * Last touch on every response: hardening headers (securityHeaders.ts), plus the OAuth-mode cache
 * rules (`noStore` → `private, no-store`; `vary` → `Vary: cookie`) so a shared cache never serves
 * one viewer's page to another. Proxied fetch() responses have immutable headers; copied once.
 */
function finish(
  res: Response,
  pathname: string,
  https: boolean,
  cache: { noStore: boolean; vary: boolean }
): Response {
  const apply = (r: Response) => {
    applySecurityHeaders(r, pathname, https);
    if (cache.noStore) r.headers.set('cache-control', 'private, no-store');
    if (cache.vary) r.headers.append('vary', 'cookie');
    return r;
  };
  try {
    return apply(res);
  } catch {
    return apply(new Response(res.body, res));
  }
}

// Realm is sent verbatim in the WWW-Authenticate header, which must be Latin-1 — keep it ASCII.
const REALM = 'atlas - enter the shared password';

// Curated public surfaces that bypass Basic Auth even on a password-protected deploy: the /s
// session share cards (already gated to public projects, no cost/raw prompt) and their OG
// images, plus the default OG image. Without this, LinkedIn/Discord crawlers (which can't
// authenticate) get a 401 and the link never unfurls. Everything else stays behind the password.
function isPublicShareGet(method: string, pathname: string): boolean {
  if (method !== 'GET' && method !== 'HEAD') return false;
  return pathname.startsWith('/s/') || pathname === '/og-default.png';
}

export const handle: Handle = async ({ event, resolve }) => {
  const https = event.url.protocol === 'https:';
  if (isCrossSiteWrite(event.request, event.url)) {
    const res = new Response('cross-site write refused', { status: 403 });
    return finish(res, event.url.pathname, https, { noStore: true, vary: false });
  }
  const pass = process.env.ATLAS_BASIC_PASSWORD;
  if (pass && !isPublicShareGet(event.request.method, event.url.pathname)) {
    const user = process.env.ATLAS_BASIC_USER ?? 'guest';
    if (!checkBasicAuth(event.request.headers.get('authorization'), user, pass)) {
      return new Response('Authentication required.', {
        status: 401,
        headers: { 'www-authenticate': `Basic realm="${REALM}", charset="UTF-8"` }
      });
    }
  }

  // before anything reads a project: has a public repo gone private on Forgejo?
  await refreshVisibility();

  if (!authEnabled()) {
    const view = currentView();
    event.locals.user = null;
    event.locals.view = view;
    event.locals.access = view === 'internal' ? Access.siteAdmin(false) : Access.anonymous();
    const res = await requestContext.run({ view, access: event.locals.access }, () =>
      resolve(event)
    );
    return finish(res, event.url.pathname, https, { noStore: false, vary: false });
  }

  const { user, access } = await resolveViewer(event.cookies, https);
  event.locals.user = user;
  event.locals.access = access;
  // 'internal' = sees everything (site admin, or admin on the namespace repo — the owner)
  const view: 'internal' | 'public' = access.isSiteAdmin || access.owner ? 'internal' : 'public';
  event.locals.view = view;
  const key = user ? userKey(user) : undefined;
  // editors get their own studio worktree (push mode); computed here, created on first edit
  const checkout = key && access.anyWrite ? studioCheckoutFor(key, user) : undefined;
  const ctx = { view, access, userKey: key, ...checkout };

  const res = await requestContext.run(ctx, () => resolve(event));
  // Pages differ by who's asking: never let a shared cache serve one viewer's page to another.
  const noStore = !res.headers.has('cache-control') || access.signedIn;
  return finish(res, event.url.pathname, https, { noStore, vary: true });
};

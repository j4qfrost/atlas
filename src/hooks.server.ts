// Global request gate.
//
// 1. Optional HTTP Basic Auth (ATLAS_BASIC_PASSWORD) — a shared password in front of everything
//    except the public share cards. Unchanged.
// 2. OAuth mode (ATLAS_AUTH_SECRET set): ONE instance serves every audience. The viewer is
//    resolved per request (viewer.ts): anonymous → the public portfolio; a Forgejo account →
//    whatever Forgejo grants it (owned / collaborator / org-team repos, re-checked every
//    ATLAS_ACCESS_TTL seconds); an ATLAS_AUTH_ALLOW account → site admin. Without a secret the
//    instance keeps the old per-process ATLAS_VIEW behavior.

import { checkBasicAuth } from '$lib/server/auth';
import { currentView } from '$lib/server/data';
import { Access } from '$lib/server/access';
import { authEnabled } from '$lib/server/oauth';
import { requestContext } from '$lib/server/requestView';
import { studioCheckoutFor } from '$lib/server/studioRoot';
import { resolveViewer, userKey } from '$lib/server/viewer';
import type { Handle } from '@sveltejs/kit';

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

  if (!authEnabled()) {
    const view = currentView();
    event.locals.user = null;
    event.locals.view = view;
    event.locals.access = view === 'internal' ? Access.siteAdmin(false) : Access.anonymous();
    return requestContext.run({ view, access: event.locals.access }, () => resolve(event));
  }

  const { user, access } = await resolveViewer(event.cookies, event.url.protocol === 'https:');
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
  try {
    if (!res.headers.has('cache-control') || access.signedIn)
      res.headers.set('cache-control', 'private, no-store');
    res.headers.append('vary', 'cookie');
    return res;
  } catch {
    // proxied fetch() responses have immutable headers — copy once
    const out = new Response(res.body, res);
    out.headers.set('cache-control', 'private, no-store');
    out.headers.append('vary', 'cookie');
    return out;
  }
};

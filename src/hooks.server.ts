// Global request gate.
//
// 1. Optional HTTP Basic Auth (ATLAS_BASIC_PASSWORD) — a shared password in front of everything
//    except the public share cards. Unchanged.
// 2. OAuth mode (ATLAS_AUTH_SECRET set): ONE instance serves both audiences. The view is decided
//    per request — signed in with an allowlisted Forgejo/GitHub/Discord account → 'internal'
//    (every project, workspace, studio); anyone else → 'public'. The allowlist is re-checked on
//    every request, so removing someone takes effect immediately. Without a secret the instance
//    keeps the old per-process ATLAS_VIEW behavior.

import { checkBasicAuth } from '$lib/server/auth';
import { currentView } from '$lib/server/data';
import { SESSION_COOKIE, authEnabled, authSecret, isAllowed, type User } from '$lib/server/oauth';
import { requestContext } from '$lib/server/requestView';
import { unseal } from '$lib/server/session';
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
    event.locals.user = null;
    event.locals.view = currentView();
    return resolve(event);
  }

  const secret = authSecret() as string;
  const user = unseal<User>(secret, 'session', event.cookies.get(SESSION_COOKIE));
  event.locals.user = user;
  const view = user && isAllowed(user) ? 'internal' : 'public';
  event.locals.view = view;

  const res = await requestContext.run({ view }, () => resolve(event));
  // Pages differ by who's asking: never let a shared cache serve one viewer's page to another.
  try {
    if (!res.headers.has('cache-control') || view === 'internal')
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

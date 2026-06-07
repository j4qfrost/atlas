// Global request gate. When ATLAS_BASIC_PASSWORD is set, every request must carry valid HTTP
// Basic Auth credentials; otherwise the app is open (local/tailnet-internal use). Credentials are
// read from the environment per request — never committed.

import { checkBasicAuth } from '$lib/server/auth';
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
  return resolve(event);
};

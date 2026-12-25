// Resolve one request's viewer: session cookie → account → Forgejo grants (access.ts).
//
//   no OAuth secret (pnpm dev, ATLAS_VIEW)  → site admin for `internal`, anonymous for `public`
//   anonymous                               → public portfolio only
//   ATLAS_AUTH_ALLOW account (any provider) → site admin
//   Forgejo account                         → exactly its Forgejo grants (+ public projects)
//   GitHub / Discord account, not allowed   → signed in, public portfolio only
//
// The Forgejo token lives AES-GCM-encrypted in its own cookie. It is refreshed shortly before it
// expires (and once more if Forgejo rejects it); a refresh that fails signs the viewer out, so a
// revoked authorization or a deleted account loses access on the next request.

import type { Cookies } from '@sveltejs/kit';
import {
  Access,
  TokenRejected,
  cachedRepoLevels,
  dropCachedAccess,
  fetchRepoLevels
} from './access';
import {
  SESSION_COOKIE,
  SESSION_TTL,
  TOKEN_COOKIE,
  authSecret,
  isAllowed,
  refreshForgejo,
  type Tokens,
  type User
} from './oauth';
import { decrypt, encrypt, unseal } from './session';

export const userKey = (u: Pick<User, 'provider' | 'id' | 'login'>) =>
  `${u.provider}:${u.id || u.login.toLowerCase()}`;

export function writeTokens(cookies: Cookies, secret: string, t: Tokens, secure: boolean): void {
  cookies.set(TOKEN_COOKIE, encrypt(secret, 'forgejo-token', JSON.stringify(t)), {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure,
    maxAge: SESSION_TTL
  });
}

export function signOut(cookies: Cookies): void {
  cookies.delete(SESSION_COOKIE, { path: '/' });
  cookies.delete(TOKEN_COOKIE, { path: '/' });
}

function readTokens(cookies: Cookies, secret: string): Tokens | null {
  const raw = decrypt(secret, 'forgejo-token', cookies.get(TOKEN_COOKIE));
  if (!raw) return null;
  try {
    const t = JSON.parse(raw) as Tokens;
    return typeof t.access === 'string' ? t : null;
  } catch {
    return null;
  }
}

export interface Viewer {
  user: User | null;
  access: Access;
}

/** Refresh margin: renew a token that expires within this many seconds. */
const EARLY = 60;

export async function resolveViewer(cookies: Cookies, secure: boolean): Promise<Viewer> {
  const secret = authSecret() as string;
  const user = unseal<User>(secret, 'session', cookies.get(SESSION_COOKIE));
  if (!user) return { user: null, access: Access.anonymous() };
  // Even allowlisted Forgejo users need their actual repo grants for private playtests.
  const site = isAllowed(user) ? 'admin' : 'none';
  if (user.provider !== 'forgejo') return { user, access: new Access(site, new Map(), true) };

  let tokens = readTokens(cookies, secret);
  // a session from before Forgejo-backed access (no token): signed in, but no grants until re-login
  if (!tokens) return { user, access: new Access(site, new Map(), true) };

  const key = userKey(user);
  const refresh = async (): Promise<boolean> => {
    if (!tokens?.refresh) return false;
    try {
      tokens = await refreshForgejo(tokens.refresh);
      writeTokens(cookies, secret, tokens, secure);
      return true;
    } catch (e) {
      console.warn(`[access] refresh failed for ${key}:`, e instanceof Error ? e.message : e);
      return false;
    }
  };

  if (tokens.exp && tokens.exp - EARLY <= Date.now() / 1000 && !(await refresh())) {
    signOut(cookies);
    dropCachedAccess(key);
    return { user: null, access: Access.anonymous() };
  }
  try {
    let levels: Map<string, import('./access').Level>;
    try {
      levels = await cachedRepoLevels(key, () => fetchRepoLevels((tokens as Tokens).access));
    } catch (e) {
      if (!(e instanceof TokenRejected) || !(await refresh())) throw e;
      levels = await cachedRepoLevels(key, () => fetchRepoLevels((tokens as Tokens).access));
    }
    return { user, access: new Access(site, levels, true) };
  } catch (e) {
    if (!(e instanceof TokenRejected)) throw e;
    // Forgejo no longer honors this authorization (revoked app, deleted account, …)
    signOut(cookies);
    dropCachedAccess(key);
    return { user: null, access: Access.anonymous() };
  }
}

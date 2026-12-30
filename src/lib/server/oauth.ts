// OAuth sign-in (Forgejo / GitHub / Discord). One atlas instance serves every audience:
//   - anyone → the public portfolio;
//   - Forgejo sign-in → whatever that account can reach on Forgejo (see access.ts): the token is
//     requested with read:user and read:repository and kept encrypted in the session cookie so grants can be
//     re-resolved (and refreshed) without asking the user to sign in again;
//   - an ATLAS_AUTH_ALLOW account on any provider → site admin (break-glass).
//
// Configuration (all env, read per call so tests can vary it):
//   ATLAS_AUTH_SECRET             ≥32 chars — signs cookies. Setting it switches the instance to
//                                 OAuth mode: the view comes from the session, not ATLAS_VIEW.
//   ATLAS_AUTH_ALLOW              optional site admins: "forgejo:j4qfrost github:someone discord:1234…"
//                                 (space/comma separated; matches login case-insensitively or the
//                                 provider's numeric/stable id)
//   ATLAS_OAUTH_FORGEJO_SCOPE     default "openid profile read:user read:repository" — the token must be able
//                                 to call GET /user/repos and nothing more
//   ATLAS_ORIGIN                  public origin for redirect_uri (default: the request origin)
//   ATLAS_OAUTH_<P>_ID / _SECRET  per provider (FORGEJO, GITHUB, DISCORD); a provider is offered
//                                 only when both are set
//   ATLAS_OAUTH_FORGEJO_URL       browser-facing Forgejo base (e.g. https://git.legionofweird.dev)
//   ATLAS_OAUTH_FORGEJO_INTERNAL_URL  server-to-server base for token/userinfo (e.g.
//                                 http://forgejo:3000 inside the box's docker network, where the
//                                 public hostname resolves to a self-signed in-network proxy)

import { sha256 } from './fsx.js';

export type ProviderId = 'forgejo' | 'github' | 'discord';

export const SESSION_COOKIE = 'atlas_session';
/** the viewer's Forgejo token set, AES-GCM-encrypted (see viewer.ts) */
export const TOKEN_COOKIE = 'atlas_fgt';
export const STATE_COOKIE = 'atlas_oauth';
/** signed-in session lifetime */
export const SESSION_TTL = 60 * 60 * 24 * 14;
export const PROVIDERS: ProviderId[] = ['forgejo', 'github', 'discord'];

export interface User {
  provider: ProviderId;
  /** stable provider-side id */
  id: string;
  login: string;
  name: string;
  avatar: string | null;
}

interface Provider {
  id: ProviderId;
  label: string;
  clientId: string;
  clientSecret: string;
  authorizeUrl: string;
  tokenUrl: string;
  scope: string;
  pkce: boolean;
  fetchUser: (token: string) => Promise<User>;
}

const env = (k: string) => process.env[k]?.trim() || undefined;
const trimSlash = (s: string) => s.replace(/\/+$/, '');

export function authSecret(): string | null {
  const s = env('ATLAS_AUTH_SECRET');
  return s && s.length >= 32 ? s : null;
}

/** OAuth mode is on when a signing secret is configured. */
export const authEnabled = () => authSecret() !== null;

async function getJson(url: string, token: string, headers: Record<string, string> = {}) {
  const r = await fetch(url, {
    headers: { authorization: `Bearer ${token}`, accept: 'application/json', ...headers },
    signal: AbortSignal.timeout(10_000)
  });
  if (!r.ok) throw new Error(`${new URL(url).host} user lookup failed: ${r.status}`);
  return (await r.json()) as Record<string, unknown>;
}

const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

function provider(id: ProviderId): Provider | null {
  const P = id.toUpperCase();
  const clientId = env(`ATLAS_OAUTH_${P}_ID`);
  const clientSecret = env(`ATLAS_OAUTH_${P}_SECRET`);
  if (!clientId || !clientSecret) return null;
  if (id === 'forgejo') {
    const pub = env('ATLAS_OAUTH_FORGEJO_URL');
    if (!pub) return null;
    const base = trimSlash(pub);
    const internal = trimSlash(env('ATLAS_OAUTH_FORGEJO_INTERNAL_URL') ?? base);
    return {
      id,
      label: 'Forgejo',
      clientId,
      clientSecret,
      authorizeUrl: `${base}/login/oauth/authorize`,
      tokenUrl: `${internal}/login/oauth/access_token`,
      // GET /user/repos checks both the /user group and the repository route.
      scope: env('ATLAS_OAUTH_FORGEJO_SCOPE') ?? 'openid profile read:user read:repository',
      pkce: true,
      async fetchUser(token) {
        const u = await getJson(`${internal}/login/oauth/userinfo`, token);
        const login = str(u.preferred_username) || str(u.name);
        return {
          provider: id,
          id: str(u.sub),
          login,
          name: str(u.name) || login,
          avatar: str(u.picture) || null
        };
      }
    };
  }
  if (id === 'github') {
    return {
      id,
      label: 'GitHub',
      clientId,
      clientSecret,
      authorizeUrl: 'https://github.com/login/oauth/authorize',
      tokenUrl: 'https://github.com/login/oauth/access_token',
      scope: '', // public profile only
      pkce: true,
      async fetchUser(token) {
        const u = await getJson('https://api.github.com/user', token, {
          'user-agent': 'atlas-portfolio',
          'x-github-api-version': '2022-11-28'
        });
        const login = str(u.login);
        return {
          provider: id,
          id: str(u.id),
          login,
          name: str(u.name) || login,
          avatar: str(u.avatar_url) || null
        };
      }
    };
  }
  return {
    id,
    label: 'Discord',
    clientId,
    clientSecret,
    authorizeUrl: 'https://discord.com/oauth2/authorize',
    tokenUrl: 'https://discord.com/api/oauth2/token',
    scope: 'identify',
    pkce: false,
    async fetchUser(token) {
      const u = await getJson('https://discord.com/api/users/@me', token);
      const uid = str(u.id);
      return {
        provider: id,
        id: uid,
        login: str(u.username),
        name: str(u.global_name) || str(u.username),
        avatar: u.avatar
          ? `https://cdn.discordapp.com/avatars/${uid}/${str(u.avatar)}.png?size=64`
          : null
      };
    }
  };
}

/** Providers with credentials configured, for the sign-in page. */
export function enabledProviders(): { id: ProviderId; label: string }[] {
  return PROVIDERS.map(provider)
    .filter((p): p is Provider => p !== null)
    .map(({ id, label }) => ({ id, label }));
}

export const isProviderId = (s: string): s is ProviderId => (PROVIDERS as string[]).includes(s);

// ── allowlist ────────────────────────────────────────────────────────────────────────────────

export function parseAllowlist(raw: string | undefined): Map<ProviderId, Set<string>> {
  const out = new Map<ProviderId, Set<string>>();
  for (const entry of (raw ?? '').split(/[\s,]+/).filter(Boolean)) {
    const i = entry.indexOf(':');
    if (i < 0) continue;
    const p = entry.slice(0, i).toLowerCase();
    const who = entry.slice(i + 1).toLowerCase();
    if (!isProviderId(p) || !who) continue;
    out.getOrInsertComputed(p, () => new Set()).add(who);
  }
  return out;
}

/** Is this signed-in account a site admin (break-glass allowlist)? (login or stable id) */
export function isAllowed(
  user: Pick<User, 'provider' | 'id' | 'login'>,
  raw = env('ATLAS_AUTH_ALLOW')
): boolean {
  const set = parseAllowlist(raw).get(user.provider);
  if (!set) return false;
  return set.has(user.login.toLowerCase()) || (user.id !== '' && set.has(user.id.toLowerCase()));
}

// ── flow ─────────────────────────────────────────────────────────────────────────────────────

export const redirectUri = (origin: string, id: ProviderId) =>
  `${trimSlash(env('ATLAS_ORIGIN') ?? origin)}/auth/callback/${id}`;

export const pkceChallenge = (verifier: string) => sha256(verifier, 'base64url');

export function authorizeUrl(
  id: ProviderId,
  origin: string,
  state: string,
  verifier: string
): string | null {
  const p = provider(id);
  if (!p) return null;
  const u = new URL(p.authorizeUrl);
  u.searchParams.set('client_id', p.clientId);
  u.searchParams.set('redirect_uri', redirectUri(origin, id));
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('state', state);
  if (p.scope) u.searchParams.set('scope', p.scope);
  if (p.pkce) {
    u.searchParams.set('code_challenge', pkceChallenge(verifier));
    u.searchParams.set('code_challenge_method', 'S256');
  }
  return u.toString();
}

/** A provider token set. Only Forgejo's is kept (encrypted in the session); others are dropped. */
export interface Tokens {
  access: string;
  refresh: string | null;
  /** unix seconds when `access` expires (0 = unknown) */
  exp: number;
}

// Forgejo 17 uses unauthorized_client for several different code-exchange failures.
// Log only fixed categories: token endpoint responses can include sensitive data.
const exchangeReasons = new Map([
  ['invalid client secret', 'client-secret'],
  ['invalid empty client secret', 'client-secret'],
  ['unexpected redirect URI', 'redirect-uri'],
  ['redirect_uri does not match the authorization request', 'redirect-uri'],
  ['client is not authorized', 'authorization-code'],
  ['failed PKCE code challenge', 'pkce']
]);

async function tokenRequest(p: Provider, body: URLSearchParams): Promise<Tokens> {
  body.set('client_id', p.clientId);
  body.set('client_secret', p.clientSecret);
  const r = await fetch(p.tokenUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body,
    signal: AbortSignal.timeout(10_000)
  });
  const j = (await r.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };
  if (!r.ok || !j?.access_token) {
    if (
      p.id === 'forgejo' &&
      body.get('grant_type') === 'authorization_code' &&
      j?.error === 'unauthorized_client'
    ) {
      const reason = exchangeReasons.get(j.error_description ?? '') ?? 'unspecified';
      throw new Error(`token request failed: unauthorized_client (${reason})`);
    }
    throw new Error(`token request failed: HTTP ${r.status}`);
  }
  return {
    access: j.access_token,
    refresh: j.refresh_token ?? null,
    exp: j.expires_in ? Math.floor(Date.now() / 1000) + j.expires_in : 0
  };
}

/** Exchange the code and fetch the account. Throws on any provider error. */
export async function completeLogin(
  id: ProviderId,
  origin: string,
  code: string,
  verifier: string
): Promise<{ user: User; tokens: Tokens }> {
  const p = provider(id);
  if (!p) throw new Error(`${id} sign-in is not configured`);
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri(origin, id)
  });
  if (p.pkce) body.set('code_verifier', verifier);
  const tokens = await tokenRequest(p, body);
  return { user: await p.fetchUser(tokens.access), tokens };
}

/** Trade a Forgejo refresh token for a new token set. Throws when it's expired or revoked. */
export async function refreshForgejo(refresh: string): Promise<Tokens> {
  const p = provider('forgejo');
  if (!p) throw new Error('forgejo sign-in is not configured');
  const t = await tokenRequest(
    p,
    new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh })
  );
  // Forgejo may not rotate the refresh token — keep the old one then
  return { ...t, refresh: t.refresh ?? refresh };
}

/** Only same-site relative paths survive as a post-login destination. */
export function safeReturnTo(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return '/';
  if (raw.startsWith('/auth/')) return '/';
  return raw.slice(0, 512);
}

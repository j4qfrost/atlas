// Stateless signed cookies (HMAC-SHA256 over a base64url JSON payload) for the login session and
// the short-lived OAuth state. No server-side store: a deploy restart never logs anyone out, and
// revocation is the allowlist (re-checked on every request) or rotating ATLAS_AUTH_SECRET.

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const b64u = (b: Buffer | string) => Buffer.from(b).toString('base64url');

function mac(secret: string, purpose: string, body: string): string {
  // `purpose` domain-separates the cookies, so a state cookie can never pass as a session.
  return createHmac('sha256', secret).update(`${purpose}.${body}`).digest('base64url');
}

/** `<payload>.<mac>`; `exp` (unix seconds) is added to the payload. */
export function seal<T extends object>(
  secret: string,
  purpose: string,
  payload: T,
  ttlSeconds: number,
  now = Date.now()
): string {
  const body = b64u(JSON.stringify({ ...payload, exp: Math.floor(now / 1000) + ttlSeconds }));
  return `${body}.${mac(secret, purpose, body)}`;
}

/** The payload, or null when missing / tampered / expired / signed for another purpose. */
export function unseal<T extends object>(
  secret: string,
  purpose: string,
  token: string | undefined | null,
  now = Date.now()
): (T & { exp: number }) | null {
  if (!token || token.length > 4096) return null;
  const dot = token.lastIndexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const got = Buffer.from(token.slice(dot + 1));
  const want = Buffer.from(mac(secret, purpose, body));
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T & { exp: number };
    if (typeof p.exp !== 'number' || p.exp * 1000 <= now) return null;
    return p;
  } catch {
    return null;
  }
}

export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');

// Stateless signed cookies (HMAC-SHA256 over a base64url JSON payload) for the login session and
// the short-lived OAuth state. No server-side store: a deploy restart never logs anyone out, and
// revocation is Forgejo itself (grants are re-resolved every ATLAS_ACCESS_TTL), the allowlist, or
// rotating ATLAS_AUTH_SECRET.

import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual
} from 'node:crypto';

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

// ── encrypted values (provider tokens) ───────────────────────────────────────────────────────
// The session cookie is signed, not encrypted — fine for a profile, not for an OAuth token. The
// viewer's Forgejo token rides inside the cookie AES-256-GCM-encrypted under a key derived from
// the signing secret, so atlas stays stateless (no session table) and only this server can read it.

const encKey = (secret: string, purpose: string) =>
  createHmac('sha256', secret).update(`enc.${purpose}`).digest();

/** base64url(iv ‖ tag ‖ ciphertext) */
export function encrypt(secret: string, purpose: string, plaintext: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', encKey(secret, purpose), iv);
  const body = Buffer.concat([c.update(plaintext, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url');
}

/** The plaintext, or null when missing / tampered / encrypted for another purpose or secret. */
export function decrypt(
  secret: string,
  purpose: string,
  token: string | undefined | null
): string | null {
  if (!token || token.length > 8192) return null;
  try {
    const raw = Buffer.from(token, 'base64url');
    if (raw.length < 29) return null;
    const d = createDecipheriv('aes-256-gcm', encKey(secret, purpose), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

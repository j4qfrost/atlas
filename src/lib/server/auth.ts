// HTTP Basic Auth gate for the whole app. Enabled only when ATLAS_BASIC_PASSWORD is set, so
// local dev / tailnet-internal use stays frictionless while a shared public deploy is protected.
// The check is pure + constant-time so it is unit-testable and not timing-leaky.

import { timingSafeEqual } from 'node:crypto';

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  // Length leaks anyway via the buffers; compare lengths first to avoid timingSafeEqual throwing.
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

/** Validate an `Authorization: Basic …` header against the expected credentials. */
export function checkBasicAuth(
  header: string | null,
  expectedUser: string,
  expectedPass: string
): boolean {
  if (!header || !header.startsWith('Basic ')) return false;
  let decoded: string;
  try {
    decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
  } catch {
    return false;
  }
  const idx = decoded.indexOf(':');
  if (idx < 0) return false;
  const user = decoded.slice(0, idx);
  const pass = decoded.slice(idx + 1);
  // Evaluate both halves regardless of the first result to keep timing uniform.
  const userOk = safeEqual(user, expectedUser);
  const passOk = safeEqual(pass, expectedPass);
  return userOk && passOk;
}

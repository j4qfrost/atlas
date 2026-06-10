// The integration seam. Every adapter is server-only, reads its config from the environment,
// and *degrades gracefully*: it resolves to an `IntegrationResult<T>` — never throws — so a
// dead service never breaks a page. Add a new service by dropping a module here that exports a
// Probe<T> and wiring it into a route or load function.

/**
 * The shared result envelope for every integration adapter. `ok: false` carries a short
 * machine-readable reason (`'stub'`, `'http 500'`, `'unreachable'`, …); `offline: true` marks
 * network-level unreachability as opposed to an application-level miss.
 */
export type IntegrationResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: string; offline?: boolean };

/** Wrap a successful adapter value. */
export function ok<T>(data: T): IntegrationResult<T> {
  return { ok: true, data };
}

/** Wrap an adapter failure. Pass `offline: true` when the service itself was unreachable. */
export function fail(reason: string, offline?: boolean): IntegrationResult<never> {
  return offline ? { ok: false, reason, offline } : { ok: false, reason };
}

/** Unwrap a result to its data, or null — for callers that keep a nullable wire format. */
export function dataOrNull<T>(result: IntegrationResult<T>): T | null {
  return result.ok ? result.data : null;
}

/** A service probe: resolves to a result envelope; it never rejects. */
export type Probe<T> = (...args: string[]) => Promise<IntegrationResult<T>>;

/** Default request timeout for integration calls (ms). */
export const INTEGRATION_TIMEOUT_MS = 4000;

/** A fetch that never throws on timeout/network error — returns null instead. */
export async function safeFetch(url: string, init?: RequestInit): Promise<Response | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(INTEGRATION_TIMEOUT_MS), ...init });
    return res;
  } catch {
    return null;
  }
}

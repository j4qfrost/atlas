// The integration seam. Every adapter is server-only, reads its config from the environment,
// and *degrades gracefully*: it returns `null` (offline / unavailable) instead of throwing, so a
// dead service never breaks a page. Add a new service by dropping a module here that exports a
// Probe<T> and wiring it into a route or load function.

/** A service probe: resolves to its data, or null when the service is unreachable. */
export type Probe<T> = (...args: string[]) => Promise<T | null>;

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

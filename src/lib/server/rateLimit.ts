// Per-client token buckets for the endpoints anonymous visitors can reach that cost something
// downstream: an Ollama embed on snowman (search), a disk write or snowman generation queue
// (explain), Forgejo API calls (status), OAuth state cookies (login). In-process and bounded —
// the box runs one atlas container, so there is nothing to share.

import { error } from '@sveltejs/kit';

interface Bucket {
  t: number;
  n: number;
}

const MAX_KEYS = 10_000;

export class RateLimiter {
  readonly #buckets = new Map<string, Bucket>();

  constructor(
    /** sustained requests per minute (also the burst size) */
    readonly perMin: number,
    private readonly now: () => number = Date.now
  ) {}

  /** Take one token for `key`; false when the bucket is empty. */
  allow(key: string): boolean {
    const now = this.now();
    const b = this.#buckets.get(key) ?? { t: now, n: this.perMin };
    b.n = Math.min(this.perMin, b.n + ((now - b.t) / 60_000) * this.perMin);
    b.t = now;
    const ok = b.n >= 1;
    if (ok) b.n -= 1;
    // re-insert so the Map's insertion order is LRU-ish; evict the oldest when full
    this.#buckets.delete(key);
    this.#buckets.set(key, b);
    if (this.#buckets.size > MAX_KEYS)
      this.#buckets.delete(this.#buckets.keys().next().value as string);
    return ok;
  }

  get size(): number {
    return this.#buckets.size;
  }
}

/**
 * The client's address. Behind the Cloudflare tunnel `cf-connecting-ip` is set by Cloudflare (the
 * origin isn't reachable around it); elsewhere fall back to the socket address.
 */
export function clientKey(request: Request, getClientAddress: () => string): string {
  const cf = request.headers.get('cf-connecting-ip');
  if (cf) return cf;
  try {
    return getClientAddress();
  } catch {
    return 'unknown';
  }
}

/** 429 unless `limiter` has a token for this client. */
export function enforce(
  limiter: RateLimiter,
  request: Request,
  getClientAddress: () => string
): void {
  if (!limiter.allow(clientKey(request, getClientAddress))) {
    throw error(429, 'Too many requests, slow down');
  }
}

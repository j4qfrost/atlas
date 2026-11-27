// Guard between anonymous search traffic and the Ollama embedder on snowman (the home LAN, over
// the tailnet). A query is normalized + length-capped, identical queries are served from an LRU
// cache, and at most MAX_INFLIGHT embeds run at once. Over the cap the caller gets a failure and
// falls back to text search, so a flood degrades the ranking instead of queueing work on snowman.

import { type IntegrationResult, fail } from './integrations/types';

export const MAX_QUERY = 200;
const CACHE_SIZE = 256;
const MAX_INFLIGHT = 2;

/** Collapse whitespace, cap the length: what actually gets embedded (and cached). */
export function normalizeQuery(q: string): string {
  return q.replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY);
}

export function makeEmbedGuard(
  embed: (text: string) => Promise<IntegrationResult<number[]>>,
  opts: { cacheSize?: number; maxInflight?: number } = {}
) {
  const cacheSize = opts.cacheSize ?? CACHE_SIZE;
  const maxInflight = opts.maxInflight ?? MAX_INFLIGHT;
  const cache = new Map<string, number[]>();
  let inflight = 0;

  return async function guardedEmbed(query: string): Promise<IntegrationResult<number[]>> {
    const key = normalizeQuery(query).toLowerCase();
    const hit = cache.get(key);
    if (hit) {
      cache.delete(key);
      cache.set(key, hit);
      return { ok: true, data: hit };
    }
    if (inflight >= maxInflight) return fail('embedder busy', true);
    inflight++;
    try {
      const r = await embed(key);
      if (r.ok) {
        cache.set(key, r.data);
        if (cache.size > cacheSize) cache.delete(cache.keys().next().value as string);
      }
      return r;
    } finally {
      inflight--;
    }
  };
}

import { loadProjects } from '$lib/server/data';
import { makeEmbedGuard, normalizeQuery } from '$lib/server/embedGuard';
import { loadEmbeddings } from '$lib/server/embeddings';
import { embedQuery } from '$lib/server/integrations/ollama';
import { RateLimiter, enforce } from '$lib/server/rateLimit';
import { rankByText, rankByVector } from '$lib/search';
import { error, json } from '@sveltejs/kit';

const LIMIT = 24;
// Anonymous visitors can reach this, and a semantic query costs an Ollama embed on snowman:
// rate-limit per client, cap the body, and cache/cap the embedder (embedGuard.ts).
const MAX_BODY = 4096;
const limiter = new RateLimiter(30);
const embed = makeEmbedGuard(embedQuery);

export const POST = async ({ request, getClientAddress }) => {
  enforce(limiter, request, getClientAddress);
  const raw = await request.text();
  if (raw.length > MAX_BODY) throw error(413, 'query too large');
  let body: { query?: unknown } = {};
  try {
    body = JSON.parse(raw);
  } catch {
    /* empty / malformed → treated as an empty query */
  }
  const query = typeof body.query === 'string' ? normalizeQuery(body.query) : '';
  const records = loadProjects();

  if (!query) return json({ mode: 'text', hits: records.map((r) => ({ name: r.name, score: 0 })) });

  // Restrict results to projects visible in the current view (no leaking internal names).
  const allowed = new Set(records.map((r) => r.name));

  const vec = await embed(query);
  if (vec.ok) {
    return json({
      mode: 'semantic',
      hits: rankByVector(vec.data, await loadEmbeddings(), allowed).slice(0, LIMIT)
    });
  }
  return json({ mode: 'text', hits: rankByText(query, records).slice(0, LIMIT) });
};

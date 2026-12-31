// Ollama integration — embeds a free-text query for semantic search. v0.1 live integration.
// Endpoint + model per ~/Projects/MODELS.md (mxbai-embed-large, 1024d).

import { type IntegrationResult, fail, fetchJson, ok } from './types.js';

// Set OLLAMA_URL to an empty string to turn semantic search off (text search answers at once).
const OLLAMA_URL = process.env.OLLAMA_URL ?? 'http://snowman:11434';
const EMBED_MODEL = process.env.OLLAMA_EMBED_MODEL ?? 'mxbai-embed-large';

/** Embed `text` into a vector; fails (never throws) if Ollama is unreachable / errors. */
export async function embedQuery(text: string): Promise<IntegrationResult<number[]>> {
  if (!OLLAMA_URL) return fail('not configured', true);
  const r = await fetchJson<{ embedding?: number[] }>(`${OLLAMA_URL}/api/embeddings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: EMBED_MODEL, prompt: text })
  });
  if (!r.ok) return r;
  const v = r.data.embedding;
  return Array.isArray(v) && v.length ? ok(v) : fail('empty embedding');
}

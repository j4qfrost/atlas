// Ollama integration — embeds a free-text query for semantic search. v0.1 live integration.
// Endpoint + model per ~/Projects/MODELS.md (mxbai-embed-large, 1024d).

import { type IntegrationResult, fail, ok, safeFetch } from './types.js';

const OLLAMA_URL = process.env.OLLAMA_URL ?? 'http://snowman:11434';
const EMBED_MODEL = process.env.OLLAMA_EMBED_MODEL ?? 'mxbai-embed-large';

/** Embed `text` into a vector; fails (never throws) if Ollama is unreachable / errors. */
export async function embedQuery(text: string): Promise<IntegrationResult<number[]>> {
  const res = await safeFetch(`${OLLAMA_URL}/api/embeddings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: EMBED_MODEL, prompt: text })
  });
  if (!res) return fail('unreachable', true);
  if (!res.ok) return fail(`http ${res.status}`);
  try {
    const data = (await res.json()) as { embedding?: number[] };
    if (!Array.isArray(data.embedding) || data.embedding.length === 0) {
      return fail('empty embedding');
    }
    return ok(data.embedding);
  } catch {
    return fail('invalid json');
  }
}

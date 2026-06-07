// Ollama integration — embeds a free-text query for semantic search. v0.1 live integration.
// Endpoint + model per ~/Projects/MODELS.md (mxbai-embed-large, 1024d).

import { safeFetch } from './types.js';

const OLLAMA_URL = process.env.OLLAMA_URL ?? 'http://snowman:11434';
const EMBED_MODEL = process.env.OLLAMA_EMBED_MODEL ?? 'mxbai-embed-large';

/** Embed `text` into a vector, or null if Ollama is unreachable / errors. */
export async function embedQuery(text: string): Promise<number[] | null> {
  const res = await safeFetch(`${OLLAMA_URL}/api/embeddings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: EMBED_MODEL, prompt: text })
  });
  if (!res || !res.ok) return null;
  try {
    const data = (await res.json()) as { embedding?: number[] };
    return Array.isArray(data.embedding) && data.embedding.length > 0 ? data.embedding : null;
  } catch {
    return null;
  }
}

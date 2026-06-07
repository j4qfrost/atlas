// Pure ranking helpers for the search endpoint: cosine ranking over embedding vectors, and a
// token-overlap text fallback used when Ollama is unreachable. No I/O here — easily testable.

import type { ProjectRecord, SearchHit } from './types.js';

export function cosineSim(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

/**
 * Rank projects by cosine similarity of their cached embedding to the query vector.
 * `allowed`, when given, restricts results to visible projects (so the public view never
 * leaks an internal project's name through search).
 */
export function rankByVector(
  queryVec: number[],
  embeddings: Record<string, number[]>,
  allowed?: Set<string>
): SearchHit[] {
  const hits: SearchHit[] = [];
  for (const [name, vec] of Object.entries(embeddings)) {
    if (allowed && !allowed.has(name)) continue;
    hits.push({ name, score: cosineSim(queryVec, vec) });
  }
  return hits.sort((a, b) => b.score - a.score);
}

/** Token-overlap fallback: fraction of query tokens present in name + blurb + domains. */
export function rankByText(query: string, records: ProjectRecord[]): SearchHit[] {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return records.map((r) => ({ name: r.name, score: 0 }));
  const hits: SearchHit[] = [];
  for (const r of records) {
    const hay = [r.name, r.blurb, r.stack, ...(r.domains ?? [])].join(' ').toLowerCase();
    const matched = tokens.filter((t) => hay.includes(t)).length;
    if (matched > 0) hits.push({ name: r.name, score: matched / tokens.length });
  }
  return hits.sort((a, b) => b.score - a.score);
}

import { loadProjects } from '$lib/server/data';
import { embedQuery } from '$lib/server/integrations/ollama';
import { rankByText, rankByVector } from '$lib/search';
import { json } from '@sveltejs/kit';
import embeddingsData from '../../../../data/embeddings.json';

const EMBEDDINGS = embeddingsData as unknown as Record<string, number[]>;
const LIMIT = 24;

export const POST = async ({ request }) => {
  const body = (await request.json().catch(() => ({}))) as { query?: string };
  const query = (body.query ?? '').trim();
  const records = loadProjects();

  if (!query) return json({ mode: 'text', hits: records.map((r) => ({ name: r.name, score: 0 })) });

  // Restrict results to projects visible in the current view (no leaking internal names).
  const allowed = new Set(records.map((r) => r.name));

  const vec = await embedQuery(query);
  if (vec.ok) {
    return json({
      mode: 'semantic',
      hits: rankByVector(vec.data, EMBEDDINGS, allowed).slice(0, LIMIT)
    });
  }
  return json({ mode: 'text', hits: rankByText(query, records).slice(0, LIMIT) });
};

import { loadProjects } from '$lib/server/data';
import { embedQuery } from '$lib/server/integrations/ollama';
import { rankByText, rankByVector } from '$lib/search';
import { json } from '@sveltejs/kit';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const LIMIT = 24;

// Read the ~1 MB vector snapshot from disk on first use instead of `import`ing it: bundling it
// made the server build re-parse a giant JSON AST and OOM the 768 MiB CI step. The deploys run
// from the app root (snowman checkout / the image's /app), where data/ is present.
let embeddings: Promise<Record<string, number[]>> | null = null;
function loadEmbeddings(): Promise<Record<string, number[]>> {
  embeddings ??= readFile(
    join(process.env.ATLAS_PUBLISHED_ROOT ?? process.cwd(), 'data', 'embeddings.json'),
    'utf8'
  )
    .then((s) => JSON.parse(s) as Record<string, number[]>)
    .catch(() => {
      embeddings = null; // retry next time; fall back to text search now
      return {};
    });
  return embeddings;
}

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
      hits: rankByVector(vec.data, await loadEmbeddings(), allowed).slice(0, LIMIT)
    });
  }
  return json({ mode: 'text', hits: rankByText(query, records).slice(0, LIMIT) });
};

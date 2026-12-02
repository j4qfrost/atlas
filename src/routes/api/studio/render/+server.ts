import { previewDiagram } from '$lib/server/diagrams';
import { error, json } from '@sveltejs/kit';

/** Live preview: { owner, source } → rendered SVG + diagnostics. Writes nothing. */
export const POST = async ({ request }) => {
  const b = (await request.json().catch(() => null)) as {
    owner?: unknown;
    source?: unknown;
  } | null;
  if (!b || typeof b.owner !== 'string' || typeof b.source !== 'string')
    throw error(400, 'expected { owner: string, source: string }');
  return json(await previewDiagram(b.owner, b.source));
};

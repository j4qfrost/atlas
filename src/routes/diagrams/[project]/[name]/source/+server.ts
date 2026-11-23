import { json, error } from '@sveltejs/kit';
import { writeDiagramSource } from '$lib/server/diagrams';

// Dev + internal only (writeDiagramSource → assertEditable 404s otherwise). The editor PUTs the
// source here; the dev watcher then re-renders and pushes the result over HMR.
export const PUT = async ({ params, request, url }) => {
  // JSON fetch isn't covered by SvelteKit's form-CSRF check — require same-origin explicitly.
  if (request.headers.get('origin') !== url.origin) throw error(403, 'cross-origin write refused');
  const body = (await request.json().catch(() => null)) as { source?: unknown } | null;
  if (!body || typeof body.source !== 'string') throw error(400, 'expected { source: string }');
  await writeDiagramSource(params.project, params.name, body.source);
  return json({ ok: true });
};

import { deleteDiagram, saveDiagramSource } from '$lib/server/diagrams';
import { error, json } from '@sveltejs/kit';

// The editor's write surface. Internal view + editing enabled only (saveDiagramSource /
// deleteDiagram → assertEditable 404s otherwise). JSON fetches aren't covered by SvelteKit's
// form-CSRF check, so require same-origin explicitly.
// Compare HOSTS, not full origins: adapter-node assumes https unless ORIGIN is set, so a plain
// http instance (snowman, behind tailscale serve) would otherwise refuse its own editor. A
// cross-site request still carries a different host and is refused.
function sameOrigin(request: Request, url: URL) {
  const origin = request.headers.get('origin');
  let host: string | null = null;
  try {
    host = origin ? new URL(origin).host : null;
  } catch {
    host = null;
  }
  if (!host || host !== url.host) throw error(403, 'cross-origin write refused');
}

/** Save + render synchronously → { ok, v, title, caption } | { ok: false, error }. */
export const PUT = async ({ params, request, url }) => {
  sameOrigin(request, url);
  const body = (await request.json().catch(() => null)) as { source?: unknown } | null;
  if (!body || typeof body.source !== 'string') throw error(400, 'expected { source: string }');
  return json(await saveDiagramSource(params.project, params.name, body.source));
};

export const DELETE = async ({ params, request, url }) => {
  sameOrigin(request, url);
  await deleteDiagram(params.project, params.name);
  return json({ ok: true });
};

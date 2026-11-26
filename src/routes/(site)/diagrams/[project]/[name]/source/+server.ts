import {
  deleteDiagram,
  newDiagramTemplate,
  readDiagramSource,
  saveDiagramSource,
  sha256
} from '$lib/server/diagrams';
import { assertSameOrigin } from '$lib/server/sameOrigin';
import { error, json } from '@sveltejs/kit';

// The editor's read/write surface. Internal view + editing enabled only (every call below
// assertEditable()s → 404 otherwise).

/**
 * Raw .d2 source → { source, sha, template }. For a diagram that doesn't exist yet source/sha are
 * null and `template` carries the owner-appropriate starter.
 */
export const GET = async ({ params }) => {
  const source = await readDiagramSource(params.project, params.name);
  return json({
    source,
    sha: source === null ? null : sha256(source),
    template: source === null ? newDiagramTemplate(params.project, params.name) : null
  });
};

/**
 * Save + render synchronously → { ok, v, title, caption, sha } | { ok: false, error, sha }.
 * Optional `baseSha` (string, or null for "expected new") turns on 409 conflict detection.
 */
export const PUT = async ({ params, request, url }) => {
  assertSameOrigin(request, url);
  const body = (await request.json().catch(() => null)) as {
    source?: unknown;
    baseSha?: unknown;
  } | null;
  if (!body || typeof body.source !== 'string') throw error(400, 'expected { source: string }');
  const base =
    body.baseSha === undefined ? undefined : typeof body.baseSha === 'string' ? body.baseSha : null;
  const r = await saveDiagramSource(params.project, params.name, body.source, base);
  const written = body.source.endsWith('\n') ? body.source : `${body.source}\n`;
  return json({ ...r, sha: sha256(written) });
};

export const DELETE = async ({ params, request, url }) => {
  assertSameOrigin(request, url);
  await deleteDiagram(params.project, params.name);
  return json({ ok: true });
};

import { EVENTS, type ExplainEvent } from '$lib/explainPolicy';
import { explain, signal } from '$lib/server/explain';
import { RateLimiter, enforce } from '$lib/server/rateLimit';
import { assertSameOrigin } from '$lib/server/sameOrigin';
import { error, json } from '@sveltejs/kit';

// Node explanations for the diagram viewer's right-click "Explain". View-gated like every
// diagram surface (an invisible diagram 404s); see $lib/server/explain for cache + policy.

const NODE_RE = /^[^\0\n]{1,300}$/;
const SESSION_RE = /^[A-Za-z0-9_-]{8,64}$/;

// GET can enqueue a generation job (drained on snowman later); POST writes a usage signal to disk.
const reads = new RateLimiter(60);
const writes = new RateLimiter(60);

export const GET = async ({ params, url, request, getClientAddress }) => {
  enforce(reads, request, getClientAddress);
  const node = url.searchParams.get('node') ?? '';
  if (!NODE_RE.test(node)) throw error(400, 'node required');
  const r = await explain(params.project, params.name, node);
  if (!r) throw error(404, 'Not found');
  return json(r, { headers: { 'cache-control': 'private, no-store' } });
};

export const POST = async ({ params, request, url, getClientAddress }) => {
  assertSameOrigin(request, url);
  let body: { node?: unknown; event?: unknown; session?: unknown };
  try {
    body = await request.json();
  } catch {
    throw error(400, 'json body required');
  }
  const { node, event, session } = body;
  if (typeof node !== 'string' || !NODE_RE.test(node)) throw error(400, 'bad node');
  if (typeof event !== 'string' || !(EVENTS as readonly string[]).includes(event))
    throw error(400, 'bad event');
  if (typeof session !== 'string' || !SESSION_RE.test(session)) throw error(400, 'bad session');
  enforce(writes, request, getClientAddress);
  const ok = await signal(params.project, params.name, node, event as ExplainEvent, session);
  return json({ ok });
};

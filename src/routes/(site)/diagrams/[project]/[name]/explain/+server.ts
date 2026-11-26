import { EVENTS, type ExplainEvent } from '$lib/explainPolicy';
import { explain, signal } from '$lib/server/explain';
import { assertSameOrigin } from '$lib/server/sameOrigin';
import { error, json } from '@sveltejs/kit';

// Node explanations for the diagram viewer's right-click "Explain". View-gated like every
// diagram surface (an invisible diagram 404s); see $lib/server/explain for cache + policy.

const NODE_RE = /^[^\0\n]{1,300}$/;
const SESSION_RE = /^[A-Za-z0-9_-]{8,64}$/;

export const GET = async ({ params, url }) => {
  const node = url.searchParams.get('node') ?? '';
  if (!NODE_RE.test(node)) throw error(400, 'node required');
  const r = await explain(params.project, params.name, node);
  if (!r) throw error(404, 'Not found');
  return json(r, { headers: { 'cache-control': 'private, no-store' } });
};

// Per-client token bucket: signals are cheap but written to disk.
const buckets = new Map<string, { t: number; n: number }>();
function allow(key: string, perMin = 60): boolean {
  const now = Date.now();
  const b = buckets.get(key) ?? { t: now, n: perMin };
  b.n = Math.min(perMin, b.n + ((now - b.t) / 60_000) * perMin);
  b.t = now;
  if (b.n < 1) return false;
  b.n -= 1;
  buckets.set(key, b);
  if (buckets.size > 10_000) buckets.delete(buckets.keys().next().value as string);
  return true;
}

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
  let client = 'unknown';
  try {
    client = request.headers.get('cf-connecting-ip') ?? getClientAddress();
  } catch {
    /* no address in some adapters/tests */
  }
  if (!allow(client)) throw error(429, 'slow down');
  const ok = await signal(params.project, params.name, node, event as ExplainEvent, session);
  return json({ ok });
};

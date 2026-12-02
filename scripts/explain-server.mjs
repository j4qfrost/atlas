#!/usr/bin/env node
// explain-server — the snowman side of diagram-node explanations. Same posture as the forge
// ledger API: binds loopback, reached by the box over `tailscale serve --tcp 8452 → :8087`.
//
//   POST /explain   { descriptor, hint? }  → explanation (explain-core.explainNode)
//   POST /context   { descriptor }         → retrieved snippets + sourceHash (cheap; drift checks)
//   GET  /health
//
// Optional bearer token (ATLAS_EXPLAIN_TOKEN) on top of the tailnet ACL. One generation at a
// time (the GPU is shared with every other Ollama user on snowman); excess requests get 429 and
// the box queues them.
//
//   node scripts/explain-server.mjs            # PORT=8087 HOST=127.0.0.1

import { createServer } from 'node:http';
import './cli.mjs'; // Node >= 26 guard (server starts under import.meta.main)
import { SEGMENT_RE } from './diagrams.mjs';
import { gatherContext } from './explain-context.mjs';
import { explainNode } from './explain-core.mjs';

const PORT = Number(process.env.PORT ?? 8087);
const HOST = process.env.HOST ?? '127.0.0.1';
const TOKEN = process.env.ATLAS_EXPLAIN_TOKEN ?? '';

let busy = 0;
const MAX_BUSY = 1;

/** Shape-check a descriptor from the network before it reaches retrieval. */
export function checkDescriptor(d) {
  if (!d || typeof d !== 'object') return 'descriptor required';
  if (!SEGMENT_RE.test(d.project ?? '') || !SEGMENT_RE.test(d.repo ?? ''))
    return 'bad project/repo';
  if (typeof d.id !== 'string' || d.id.length > 300) return 'bad id';
  if (typeof d.label !== 'string' || d.label.length > 600) return 'bad label';
  for (const a of [...(d.anchors?.src ?? []), ...(d.anchors?.doc ?? [])]) {
    if (typeof a !== 'string' || a.length > 300 || a.includes('..') || a.startsWith('/'))
      return `bad anchor ${a}`;
  }
  if (JSON.stringify(d).length > 32_000) return 'descriptor too large';
  return null;
}

function send(res, code, body) {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function body(req) {
  const chunks = [];
  let n = 0;
  for await (const c of req) {
    n += c.length;
    if (n > 64 * 1024) throw new Error('too large');
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

export const server = createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && req.url === '/health') return send(res, 200, { ok: true, busy });
    if (TOKEN && req.headers.authorization !== `Bearer ${TOKEN}`)
      return send(res, 401, { error: 'unauthorized' });
    if (req.method !== 'POST') return send(res, 405, { error: 'method' });
    const b = await body(req);
    const bad = checkDescriptor(b.descriptor);
    if (bad) return send(res, 400, { error: bad });
    if (req.url === '/context') {
      const c = gatherContext(b.descriptor);
      return send(res, 200, {
        sourceHash: c.sourceHash,
        coverage: c.coverage,
        snippets: c.snippets
      });
    }
    if (req.url === '/explain') {
      if (busy >= MAX_BUSY) return send(res, 429, { error: 'busy' });
      busy++;
      try {
        const hint = typeof b.hint === 'string' ? b.hint.slice(0, 500) : undefined;
        return send(res, 200, await explainNode(b.descriptor, { hint }));
      } finally {
        busy--;
      }
    }
    send(res, 404, { error: 'not found' });
  } catch (e) {
    send(res, 400, { error: String(e?.message ?? e) });
  }
});

if (import.meta.main) {
  server.listen(PORT, HOST, () => console.log(`explain-server on http://${HOST}:${PORT}`));
}

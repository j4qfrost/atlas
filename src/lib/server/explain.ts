// Box side of diagram-node explanations: cache, usage signals, rebuild queue.
//
//   viewer right-click → GET  /diagrams/<owner>/<name>/explain?node=<id>   (cached | generate | pending)
//                        POST /diagrams/<owner>/<name>/explain             (usage signal)
//
// Generation happens on snowman (scripts/explain-server.mjs: retrieval over the ~/Projects
// checkouts + Ollama), reached at ATLAS_EXPLAIN_API over the tailnet. snowman sleeps, so:
// stale-while-revalidate, a persisted queue drained opportunistically, and graceful "pending".
//
// Store: one JSON file per diagram under ATLAS_EXPLAIN_DIR (the box mounts ~/atlas-data/explain).
// No raw identifiers are stored: sessions are random per-tab ids from the client, hashed with a
// process salt; counts are aggregated per node and reset when the explanation is rebuilt.

import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describeNode, type NodeDescriptor } from '../../../scripts/d2nodes.mjs';
import { ROOT, projectVisibility } from '../../../scripts/diagrams.mjs';
import {
  type EntryState,
  type ExplainEvent,
  PIN_DAYS,
  type Version,
  decide,
  emptyStats,
  record
} from '../explainPolicy';
import { currentView, readableNames } from './data';
import { findDiagram, readVisibleSource } from './diagrams';

const DIR = process.env.ATLAS_EXPLAIN_DIR ?? join(ROOT, '.explain-cache');
const API = process.env.ATLAS_EXPLAIN_API ?? 'http://127.0.0.1:8087';
const TOKEN = process.env.ATLAS_EXPLAIN_TOKEN ?? '';
const SALT = process.env.ATLAS_AUTH_SECRET ?? randomBytes(16).toString('hex');
const GEN_TIMEOUT = 45_000;

export interface Citation {
  n: number;
  repo: string;
  path: string;
  line: number;
  kind: string;
  excerpt: string;
}

export interface Explanation {
  summary: string;
  details: string[];
  citations: Citation[];
  coverage: string;
  sourceHash: string;
  model: string;
  promptVersion: number;
  generatedAt: string;
  note?: string;
}

interface Entry extends EntryState {
  descriptorHash: string;
  descriptor: NodeDescriptor;
  explanation: Explanation;
  previousExplanation?: Explanation;
}

interface DiagramStore {
  nodes: Record<string, Entry>;
}

interface Meta {
  queue: { owner: string; name: string; node: string; hint?: string; reason: string; at: string }[];
  rebuildDay: string;
  rebuildsToday: number;
}

// ── persistence (atomic write, serialized per file) ──────────────────────────────────────────

const chains = new Map<string, Promise<unknown>>();
function serial<T>(file: string, fn: () => Promise<T>): Promise<T> {
  const prev = chains.get(file) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  chains.set(
    file,
    run.catch(() => {})
  );
  return run;
}

async function readJson<T>(file: string, empty: T): Promise<T> {
  try {
    return JSON.parse(await readFile(join(DIR, file), 'utf8')) as T;
  } catch {
    return empty;
  }
}

async function writeJson(file: string, data: unknown): Promise<void> {
  await mkdir(DIR, { recursive: true });
  const tmp = join(DIR, `.${file}.${process.pid}.tmp`);
  await writeFile(tmp, JSON.stringify(data));
  await rename(tmp, join(DIR, file));
}

const storeFile = (owner: string, name: string) => `${owner}__${name}.json`;

function update<T>(owner: string, name: string, fn: (s: DiagramStore) => T): Promise<T> {
  const f = storeFile(owner, name);
  return serial(f, async () => {
    const s = await readJson<DiagramStore>(f, { nodes: {} });
    const out = fn(s);
    await writeJson(f, s);
    return out;
  });
}

function updateMeta<T>(fn: (m: Meta) => T): Promise<T> {
  return serial('_meta.json', async () => {
    const m = await readJson<Meta>('_meta.json', { queue: [], rebuildDay: '', rebuildsToday: 0 });
    const today = new Date().toISOString().slice(0, 10);
    if (m.rebuildDay !== today) {
      m.rebuildDay = today;
      m.rebuildsToday = 0;
    }
    const out = fn(m);
    await writeJson('_meta.json', m);
    return out;
  });
}

// ── snowman client ───────────────────────────────────────────────────────────────────────────

async function post<T>(
  path: string,
  body: unknown,
  timeoutMs: number
): Promise<{ status: number; data?: T }> {
  try {
    const res = await fetch(`${API}${path}`, {
      method: 'POST',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'content-type': 'application/json',
        ...(TOKEN ? { authorization: `Bearer ${TOKEN}` } : {})
      },
      body: JSON.stringify(body)
    });
    return { status: res.status, data: res.ok ? ((await res.json()) as T) : undefined };
  } catch {
    return { status: 0 }; // unreachable / timeout (snowman asleep)
  }
}

// ── helpers ──────────────────────────────────────────────────────────────────────────────────

const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16);
const descriptorHash = (d: NodeDescriptor) => hash(JSON.stringify({ ...d, line: 0 }));
export const hashSession = (s: string) => hash(`${SALT}:${s}`);

function version(x: Explanation): Version {
  return { builtAt: x.generatedAt, model: x.model, sourceHash: x.sourceHash, stats: emptyStats() };
}

/**
 * Per-viewer scrub: an explanation may quote docs that name projects this viewer can't read.
 * Drop citations from repos outside `readable`, and withhold the explanation entirely if its
 * text names a hidden project (same rule as the diagram leak gate). `'all'` = sees everything.
 * Without a set, falls back to the public portfolio.
 */
export function scrubForView(
  x: Explanation,
  readable: 'all' | ReadonlySet<string> | 'public' | 'internal'
): Explanation | null {
  if (readable === 'all' || readable === 'internal') return x;
  const vis = projectVisibility();
  const can =
    readable === 'public'
      ? new Set([...vis].filter(([, v]) => v === 'public').map(([n]) => n))
      : readable;
  const hidden = [...vis].filter(([n]) => !can.has(n) && n !== 'notes').map(([n]) => n);
  const text = [x.summary, ...x.details].join(' ');
  if (
    hidden.some((n) =>
      new RegExp(`(^|[^a-z0-9_-])${n.replace(/-/g, '\\-')}($|[^a-z0-9_-])`, 'i').test(text)
    )
  ) {
    return null;
  }
  return { ...x, citations: x.citations.filter((c) => can.has(c.repo)) };
}

// ── generation (deduped per node) ────────────────────────────────────────────────────────────

const inflight = new Map<string, Promise<Explanation | null>>();

async function generate(
  owner: string,
  name: string,
  d: NodeDescriptor,
  opts: { hint?: string; reason: string; counted: boolean }
): Promise<Explanation | null> {
  const key = `${owner}/${name}/${d.id}`;
  const running = inflight.get(key);
  if (running) return running;
  const job = (async () => {
    const r = await post<Explanation>('/explain', { descriptor: d, hint: opts.hint }, GEN_TIMEOUT);
    if (!r.data) {
      await enqueue(owner, name, d.id, opts.reason, opts.hint);
      return null;
    }
    const x = r.data;
    await update(owner, name, (s) => {
      const old = s.nodes[d.id];
      const isRebuild = Boolean(old) && old.descriptorHash === descriptorHash(d);
      s.nodes[d.id] = {
        descriptor: d,
        descriptorHash: descriptorHash(d),
        explanation: x,
        current: version(x),
        // keep exactly one predecessor (for rollback) — only across like-for-like rebuilds
        previous: isRebuild && old.current.model !== 'none' ? old.current : undefined,
        previousExplanation:
          isRebuild && old.current.model !== 'none' ? old.explanation : undefined,
        rebuilds: [
          ...(old?.rebuilds ?? []),
          ...(opts.counted ? [new Date().toISOString()] : [])
        ].slice(-10),
        pinnedUntil: old?.pinnedUntil,
        sourceCheckedAt: x.generatedAt,
        sourceDrift: false
      };
    });
    await updateMeta((m) => {
      if (opts.counted) m.rebuildsToday++;
      // whatever path produced it, this node no longer needs its queued job
      m.queue = m.queue.filter((q) => !(q.owner === owner && q.name === name && q.node === d.id));
    });
    return x;
  })().finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}

async function enqueue(owner: string, name: string, node: string, reason: string, hint?: string) {
  await updateMeta((m) => {
    if (m.queue.some((q) => q.owner === owner && q.name === name && q.node === node)) return;
    m.queue.push({ owner, name, node, hint, reason, at: new Date().toISOString() });
    if (m.queue.length > 200) m.queue.shift();
  });
}

let draining = false;
let lastDrain = 0;
/** Work the queue a few items at a time when snowman answers; called lazily, never awaited by requests. */
export async function drainQueue(max = 3): Promise<void> {
  if (draining || Date.now() - lastDrain < 60_000) return;
  draining = true;
  lastDrain = Date.now();
  try {
    for (let i = 0; i < max; i++) {
      const item = await updateMeta((m) => m.queue[0]);
      if (!item) return;
      const src = await readJson<DiagramStore>(storeFile(item.owner, item.name), { nodes: {} });
      const d =
        src.nodes[item.node]?.descriptor ??
        (await describeVisible(item.owner, item.name, item.node, true));
      if (!d) {
        await updateMeta((m) => void m.queue.shift());
        continue;
      }
      const x = await generate(item.owner, item.name, d, {
        hint: item.hint,
        reason: item.reason,
        counted: item.reason !== 'miss'
      });
      if (!x) return; // still unreachable — leave it queued (generate re-enqueued idempotently)
      await updateMeta((m) => {
        m.queue = m.queue.filter(
          (q) => !(q.owner === item.owner && q.name === item.name && q.node === item.node)
        );
      });
    }
  } finally {
    draining = false;
  }
}

/** Descriptor for a node of a diagram the current view can see. `trusted` = queue drain (no request view). */
async function describeVisible(
  owner: string,
  name: string,
  node: string,
  trusted = false
): Promise<NodeDescriptor | null> {
  const meta = trusted ? { title: name, caption: '' } : await findDiagram(owner, name);
  if (!meta) return null;
  let source: string;
  try {
    source = trusted
      ? await readFile(
          join(process.env.ATLAS_PUBLISHED_ROOT ?? ROOT, 'diagrams', owner, `${name}.d2`),
          'utf8'
        )
      : await readVisibleSource(owner, name);
  } catch {
    return null;
  }
  return describeNode(source, node, {
    project: owner,
    diagram: name,
    title: meta.title,
    caption: meta.caption
  });
}

// ── request API ──────────────────────────────────────────────────────────────────────────────

export type ExplainResponse =
  | { status: 'ready'; explanation: Explanation; stale: boolean; label: string }
  | { status: 'pending'; label: string; reason: string }
  | { status: 'unavailable'; label: string; reason: string };

/** GET: cached (maybe revalidating), generated now (signed-in only), or pending. */
export async function explain(
  owner: string,
  name: string,
  node: string
): Promise<ExplainResponse | null> {
  const d = await describeVisible(owner, name, node);
  if (!d) return null;
  const view = currentView();
  const label = d.label.split('\n')[0];
  const store = await readJson<DiagramStore>(storeFile(owner, name), { nodes: {} });
  const e = store.nodes[d.id];
  void drainQueue();

  if (e) {
    const drift = e.descriptorHash !== descriptorHash(d); // the diagram changed around this node
    const meta = await readJson<Meta>('_meta.json', {
      queue: [],
      rebuildDay: '',
      rebuildsToday: 0
    });
    const decision = drift
      ? ({ action: 'rebuild', reason: 'diagram changed', priority: 'high' } as const)
      : decide(e, Date.now(), meta.rebuildsToday);
    const stale = decision.action === 'rebuild';
    if (decision.action === 'rebuild') {
      void generate(owner, name, d, {
        hint: 'hint' in decision ? decision.hint : undefined,
        reason: decision.reason,
        counted: !drift
      });
    } else if (decision.action === 'revert') {
      await revert(owner, name, d.id);
    } else if (decision.action === 'recheck-sources') {
      void recheckSources(owner, name, e);
    }
    const shown = scrubForView(
      decision.action === 'revert' && e.previousExplanation ? e.previousExplanation : e.explanation,
      view === 'internal' ? 'all' : readableNames()
    );
    if (shown) return { status: 'ready', explanation: shown, stale, label };
    return { status: 'unavailable', label, reason: 'not available in the public view' };
  }

  // Cache miss. Generating costs snowman GPU time: only signed-in viewers trigger it inline;
  // the public view queues it and sees "pending".
  if (view !== 'internal') {
    await enqueue(owner, name, d.id, 'miss');
    return { status: 'pending', label, reason: 'queued — explanations are generated on demand' };
  }
  const x = await generate(owner, name, d, { reason: 'miss', counted: false });
  if (!x)
    return { status: 'pending', label, reason: 'the explainer (snowman) is offline — queued' };
  return { status: 'ready', explanation: x, stale: false, label };
}

async function revert(owner: string, name: string, node: string) {
  await update(owner, name, (s) => {
    const e = s.nodes[node];
    if (!e?.previous || !e.previousExplanation) return;
    e.explanation = e.previousExplanation;
    e.current = { ...e.previous, stats: emptyStats() };
    e.previous = undefined;
    e.previousExplanation = undefined;
    e.pinnedUntil = new Date(Date.now() + PIN_DAYS * 86_400_000).toISOString();
  });
}

async function recheckSources(owner: string, name: string, e: Entry) {
  const r = await post<{ sourceHash: string }>('/context', { descriptor: e.descriptor }, 10_000);
  if (!r.data) return; // asleep — try again on a later view
  const drift = r.data.sourceHash !== e.current.sourceHash;
  await update(owner, name, (s) => {
    const n = s.nodes[e.descriptor.id];
    if (!n) return;
    n.sourceCheckedAt = new Date().toISOString();
    n.sourceDrift = drift;
  });
}

// ── signals ──────────────────────────────────────────────────────────────────────────────────

const recentViews = new Map<string, number>(); // session|node → last view ms (reopen detection)

/** POST: fold one usage event into the node's stats. Unknown nodes / uncached nodes are ignored. */
export async function signal(
  owner: string,
  name: string,
  node: string,
  ev: ExplainEvent,
  session: string
): Promise<boolean> {
  if (!(await findDiagram(owner, name))) return false;
  const sid = hashSession(session);
  const events: ExplainEvent[] = [ev];
  if (ev === 'view') {
    const k = `${sid}|${owner}/${name}/${node}`;
    const last = recentViews.get(k);
    if (last && Date.now() - last < 10 * 60_000) events.push('reopen');
    recentViews.set(k, Date.now());
    if (recentViews.size > 5000) recentViews.delete(recentViews.keys().next().value as string);
  }
  return update(owner, name, (s) => {
    const e = s.nodes[node];
    if (!e) return false;
    for (const x of events) record(e.current.stats, x, sid);
    return true;
  });
}

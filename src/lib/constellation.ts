// The /map constellation: every project the viewer can read, joined by its related-works edges,
// coloured by orchestration group. Built only from the per-viewer, already-scrubbed records
// (loadProjects), so it can't name a project the viewer can't open — unlike the hand-drawn
// portfolio maps, which name internal projects and stay owner-only.
//
// Layout is a deterministic Fruchterman–Reingold: no randomness (initial positions come from the
// sorted group/name order), a fixed iteration count, so the server render is stable and
// hydration matches.

import { cosineSim } from './search';
import type { ProjectRecord } from './types';

export interface MapNode {
  name: string;
  group: string | null;
  stack: string | null;
  kind: string | null;
  status: string | null;
  degree: number;
  x: number;
  y: number;
}

export interface MapEdge {
  a: string;
  b: string;
  /** hand-picked in related[] (vs. embedding similarity alone) */
  hand: boolean;
  score: number;
}

export interface Constellation {
  width: number;
  height: number;
  nodes: MapNode[];
  edges: MapEdge[];
  groups: string[];
}

/** Embedding neighbours below this similarity aren't drawn unless hand-picked. */
export const MIN_SCORE = 0.6;
/** With vectors: each project also links to this many nearest VISIBLE peers… */
export const PEERS = 2;
/** …when they're at least this similar. */
export const MIN_PEER_SCORE = 0.5;

/**
 * Undirected edges among `records`: related[] plus strong precomputed neighbours, deduplicated.
 * The precomputed top-8 neighbours span the whole portfolio, so in a small view most of them are
 * scrubbed away; given the blurb `vectors`, each project also gets its nearest peers WITHIN the
 * view, keeping the map connected for every viewer.
 */
export function buildEdges(
  records: ProjectRecord[],
  vectors: Record<string, number[]> = {}
): MapEdge[] {
  const names = new Set(records.map((r) => r.name));
  const edges = new Map<string, MapEdge>();
  const add = (x: string, y: string, hand: boolean, score: number) => {
    if (x === y || !names.has(x) || !names.has(y)) return;
    const [a, b] = x < y ? [x, y] : [y, x];
    const k = `${a}\0${b}`;
    const e = edges.get(k);
    if (e) {
      e.hand ||= hand;
      e.score = Math.max(e.score, score);
    } else edges.set(k, { a, b, hand, score });
  };
  for (const r of records) {
    for (const n of r.related) add(r.name, n, true, 0);
    for (const n of r.neighbors) {
      if (n.hand_related || n.score >= MIN_SCORE) add(r.name, n.name, n.hand_related, n.score);
    }
    const v = vectors[r.name];
    if (!v) continue;
    const peers = records
      .filter((o) => o.name !== r.name && vectors[o.name])
      .map((o) => ({ name: o.name, score: cosineSim(v, vectors[o.name]) }))
      .filter((o) => o.score >= MIN_PEER_SCORE)
      .sort((p, q) => q.score - p.score || p.name.localeCompare(q.name))
      .slice(0, PEERS);
    for (const o of peers) add(r.name, o.name, false, Math.round(o.score * 1e4) / 1e4);
  }
  return [...edges.values()].sort((p, q) => p.a.localeCompare(q.a) || p.b.localeCompare(q.b));
}

export function buildConstellation(
  records: ProjectRecord[],
  {
    width = 960,
    height: fixedHeight = undefined as number | undefined,
    iterations = 400,
    vectors = {} as Record<string, number[]>
  } = {}
): Constellation {
  const sorted = [...records].sort(
    (p, q) =>
      (p.group?.label ?? '~').localeCompare(q.group?.label ?? '~') || p.name.localeCompare(q.name)
  );
  const edges = buildEdges(sorted, vectors);
  const groups = [...new Set(sorted.map((r) => r.group?.label).filter((g): g is string => !!g))];
  const n = sorted.length;
  // taller canvas for bigger views, so the internal map isn't squashed against the edges
  const height = fixedHeight ?? Math.round(Math.min(900, Math.max(420, 240 + n * 13)));
  const degree = new Map<string, number>();
  for (const e of edges) {
    degree.set(e.a, (degree.get(e.a) ?? 0) + 1);
    degree.set(e.b, (degree.get(e.b) ?? 0) + 1);
  }

  // start on a circle in group order, so clusters begin together
  const pos = sorted.map((_, i) => {
    const t = (2 * Math.PI * i) / Math.max(1, n);
    return { x: width / 2 + (width / 3) * Math.cos(t), y: height / 2 + (height / 3) * Math.sin(t) };
  });
  const idx = new Map(sorted.map((r, i) => [r.name, i]));
  const k = Math.sqrt((width * height) / Math.max(1, n)) * 0.6;
  const pad = 40;

  for (let it = 0; it < iterations && n > 1; it++) {
    const temp = (width / 10) * (1 - it / iterations);
    const disp = pos.map(() => ({ x: 0, y: 0 }));
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let dx = pos[i].x - pos[j].x;
        let dy = pos[i].y - pos[j].y;
        let d = Math.hypot(dx, dy);
        if (d < 0.01) {
          // coincident: nudge apart deterministically
          dx = 0.01 * (i - j);
          dy = 0.01;
          d = Math.hypot(dx, dy);
        }
        // repulsion, plus a little extra between different groups
        const same = sorted[i].group?.label === sorted[j].group?.label;
        const f = ((k * k) / d) * (same ? 1 : 1.3);
        disp[i].x += (dx / d) * f;
        disp[i].y += (dy / d) * f;
        disp[j].x -= (dx / d) * f;
        disp[j].y -= (dy / d) * f;
      }
    }
    for (const e of edges) {
      const i = idx.get(e.a) as number;
      const j = idx.get(e.b) as number;
      const dx = pos[i].x - pos[j].x;
      const dy = pos[i].y - pos[j].y;
      const d = Math.max(0.01, Math.hypot(dx, dy));
      const f = ((d * d) / k) * (e.hand ? 1.2 : 0.8);
      disp[i].x -= (dx / d) * f;
      disp[i].y -= (dy / d) * f;
      disp[j].x += (dx / d) * f;
      disp[j].y += (dy / d) * f;
    }
    for (let i = 0; i < n; i++) {
      // gentle gravity keeps disconnected projects on the canvas
      disp[i].x += (width / 2 - pos[i].x) * 0.05;
      disp[i].y += (height / 2 - pos[i].y) * 0.05;
      const d = Math.max(0.01, Math.hypot(disp[i].x, disp[i].y));
      const step = Math.min(d, temp);
      pos[i].x = Math.min(width - pad, Math.max(pad, pos[i].x + (disp[i].x / d) * step));
      pos[i].y = Math.min(height - pad, Math.max(pad, pos[i].y + (disp[i].y / d) * step));
    }
  }

  const nodes: MapNode[] = sorted.map((r, i) => ({
    name: r.name,
    group: r.group?.label ?? null,
    stack: r.stack,
    kind: r.kind,
    status: r.status ?? null,
    degree: degree.get(r.name) ?? 0,
    x: Math.round(pos[i].x * 10) / 10,
    y: Math.round(pos[i].y * 10) / 10
  }));
  return { width, height, nodes, edges, groups };
}

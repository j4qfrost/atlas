import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import projectsData from '$data/projects.json';
import { ROOT } from '../../scripts/diagrams.mjs';
import { MIN_SCORE, PEERS, buildConstellation, buildEdges } from './constellation';
import type { ProjectRecord } from './types';
import { scrubForPublic } from './views';

const rec = (name: string, over: Partial<ProjectRecord> = {}): ProjectRecord => ({
  name,
  path: name,
  stack: 'rust',
  kind: 'cli',
  status: 'shipped',
  blurb: '',
  domains: [],
  substrates: [],
  related: [],
  visibility: 'public',
  neighbors: [],
  group: { label: 'g1', cohesion: 0.8 },
  repo: { forgejo: `https://example.test/${name}`, github: null },
  ...over
});

describe('buildEdges', () => {
  it('joins related[] and strong neighbours, once per pair, only among given records', () => {
    const recs = [
      rec('a', {
        related: ['b', 'ghost'],
        neighbors: [
          { name: 'c', score: MIN_SCORE + 0.01, tag_overlap: [], hand_related: false },
          { name: 'b', score: 0.9, tag_overlap: [], hand_related: true }
        ]
      }),
      rec('b', { related: ['a'] }),
      rec('c', {
        neighbors: [{ name: 'b', score: MIN_SCORE - 0.1, tag_overlap: [], hand_related: false }]
      })
    ];
    const e = buildEdges(recs);
    expect(e.map((x) => `${x.a}-${x.b}`)).toEqual(['a-b', 'a-c']);
    expect(e[0]).toMatchObject({ hand: true, score: 0.9 });
    expect(e[1].hand).toBe(false);
  });
});

describe('buildEdges with vectors', () => {
  it('links each project to its nearest visible peers above the floor, never to unseen names', () => {
    const recs = [rec('a'), rec('b'), rec('c'), rec('far')];
    const vectors = {
      a: [1, 0, 0],
      b: [0.9, 0.1, 0],
      c: [0.8, 0.3, 0],
      far: [0, 0, 1],
      hidden: [1, 0, 0] // not in the view: must never appear
    };
    const e = buildEdges(recs, vectors);
    const pairs = e.map((x) => `${x.a}-${x.b}`);
    expect(pairs).toEqual(['a-b', 'a-c', 'b-c']);
    expect(pairs.join()).not.toContain('hidden');
    expect(pairs.join()).not.toContain('far'); // below MIN_PEER_SCORE
    for (const r of recs.slice(0, 3)) {
      expect(e.filter((x) => x.a === r.name || x.b === r.name).length).toBeLessThanOrEqual(PEERS);
    }
  });
});

describe('buildConstellation', () => {
  const recs = ['a', 'b', 'c', 'd'].map((n, i) =>
    rec(n, { related: i ? ['a'] : [], group: { label: i % 2 ? 'g2' : 'g1', cohesion: 0.7 } })
  );

  it('is deterministic and stays inside the canvas', () => {
    const one = buildConstellation(recs);
    const two = buildConstellation([...recs].reverse());
    expect(two).toEqual(one);
    for (const n of one.nodes) {
      expect(n.x).toBeGreaterThanOrEqual(0);
      expect(n.x).toBeLessThanOrEqual(one.width);
      expect(n.y).toBeGreaterThanOrEqual(0);
      expect(n.y).toBeLessThanOrEqual(one.height);
      expect(Number.isFinite(n.x + n.y)).toBe(true);
    }
    expect(one.groups).toEqual(['g1', 'g2']);
    expect(one.nodes.find((n) => n.name === 'a')?.degree).toBe(3);
  });

  it('handles zero and one project', () => {
    expect(buildConstellation([]).nodes).toEqual([]);
    expect(buildConstellation([rec('solo')]).nodes).toHaveLength(1);
  });

  it('built from the public-scrubbed snapshot, never names an internal project', () => {
    const all = projectsData as unknown as ProjectRecord[];
    const pub = all.filter((p) => p.visibility === 'public');
    const names = new Set(pub.map((p) => p.name));
    const hidden = all.filter((p) => !names.has(p.name)).map((p) => p.name);
    const vectors = JSON.parse(readFileSync(join(ROOT, 'data/embeddings.json'), 'utf8'));
    const map = buildConstellation(
      pub.map((p) => scrubForPublic(p, names, hidden)),
      { vectors }
    );
    const text = JSON.stringify(map);
    for (const h of hidden) expect(text, h).not.toMatch(new RegExp(`"${h}"`));
    expect(map.nodes.map((n) => n.name).sort()).toEqual([...names].sort());
    // the in-view peers keep a small public map connected
    expect(map.nodes.every((n) => n.degree > 0)).toBe(true);
  });
});

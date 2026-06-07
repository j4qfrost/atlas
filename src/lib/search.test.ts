import { describe, expect, it } from 'vitest';
import { cosineSim, rankByText, rankByVector } from './search.js';
import type { ProjectRecord } from './types.js';

describe('cosineSim', () => {
  it('is 1 for identical, 0 for orthogonal', () => {
    expect(cosineSim([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosineSim([1, 0], [0, 1])).toBeCloseTo(0);
  });
  it('handles zero vectors', () => {
    expect(cosineSim([0, 0], [1, 1])).toBe(0);
  });
});

describe('rankByVector', () => {
  const emb = { a: [1, 0, 0], b: [0.9, 0.1, 0], c: [0, 1, 0] };
  it('ranks by similarity to the query', () => {
    const hits = rankByVector([1, 0, 0], emb);
    expect(hits.map((h) => h.name)).toEqual(['a', 'b', 'c']);
  });
  it('respects the allow-set', () => {
    const hits = rankByVector([1, 0, 0], emb, new Set(['b', 'c']));
    expect(hits.map((h) => h.name)).toEqual(['b', 'c']);
  });
});

describe('rankByText', () => {
  const rec = (name: string, blurb: string): ProjectRecord => ({
    name,
    path: name,
    stack: 'rust',
    kind: 'app',
    status: 'active',
    blurb,
    domains: [],
    substrates: [],
    related: [],
    visibility: 'internal',
    neighbors: [],
    group: null,
    repo: { forgejo: '', github: null }
  });
  const records = [rec('moot', 'multi agent ideation'), rec('anise', 'search re-ranking')];

  it('scores by token overlap and drops zero matches', () => {
    const hits = rankByText('agent ideation', records);
    expect(hits).toHaveLength(1);
    expect(hits[0].name).toBe('moot');
    expect(hits[0].score).toBeCloseTo(1);
  });
});

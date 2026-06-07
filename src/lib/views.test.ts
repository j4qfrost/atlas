import { describe, expect, it } from 'vitest';
import type { Neighbor, ProjectRecord } from './types.js';
import { buildGroups, resolveNeighbors } from './views.js';

const rec = (name: string, over: Partial<ProjectRecord> = {}): ProjectRecord => ({
  name,
  path: name,
  stack: 'rust',
  kind: 'app',
  status: 'active',
  blurb: '',
  domains: [],
  substrates: [],
  related: [],
  visibility: 'internal',
  neighbors: [],
  group: null,
  repo: { forgejo: '', github: null },
  ...over
});

describe('resolveNeighbors', () => {
  const byName = new Map([['moot', rec('moot', { stack: 'rust', kind: 'orchestrator' })]]);
  const neighbors: Neighbor[] = [
    { name: 'moot', score: 0.7, tag_overlap: ['llm'], hand_related: true },
    { name: 'ghost', score: 0.5, tag_overlap: [], hand_related: false }
  ];

  it('enriches present neighbours and flags absent ones', () => {
    const out = resolveNeighbors(neighbors, byName);
    expect(out[0]).toMatchObject({ name: 'moot', stack: 'rust', kind: 'orchestrator', present: true });
    expect(out[1]).toMatchObject({ name: 'ghost', stack: null, present: false });
  });
});

describe('buildGroups', () => {
  it('reconstructs groups, sorts by cohesion then members by name', () => {
    const records = [
      rec('zeta', { group: { label: 'A', cohesion: 0.9 } }),
      rec('alpha', { group: { label: 'A', cohesion: 0.9 } }),
      rec('solo', { group: { label: 'B', cohesion: 0.95 } }),
      rec('ungrouped')
    ];
    const groups = buildGroups(records);
    expect(groups.map((g) => g.label)).toEqual(['B', 'A']);
    expect(groups[1].members.map((m) => m.name)).toEqual(['alpha', 'zeta']);
  });

  it('drops members not in the supplied set (view filtering)', () => {
    const groups = buildGroups([rec('only', { group: { label: 'A', cohesion: 0.8 } })]);
    expect(groups[0].members).toHaveLength(1);
  });
});

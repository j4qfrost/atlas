import { describe, expect, it } from 'vitest';
import type { Neighbor, ProjectRecord } from './types.js';
import { buildGroups, resolveNeighbors, scrubForPublic } from './views.js';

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
    expect(out[0]).toMatchObject({
      name: 'moot',
      stack: 'rust',
      kind: 'orchestrator',
      present: true
    });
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

describe('scrubForPublic', () => {
  const pub = new Set(['pubA', 'pubB']);
  const subject = rec('pubA', {
    visibility: 'public',
    notes: 'internal annotation that names secretX',
    related: ['pubB', 'secretX'],
    neighbors: [
      { name: 'pubB', score: 0.8, tag_overlap: [], hand_related: true },
      { name: 'secretX', score: 0.7, tag_overlap: [], hand_related: false }
    ]
  });

  it('drops neighbours pointing at non-public projects', () => {
    const out = scrubForPublic(subject, pub);
    expect(out.neighbors.map((n) => n.name)).toEqual(['pubB']);
  });

  it('drops related[] entries pointing at non-public projects', () => {
    expect(scrubForPublic(subject, pub).related).toEqual(['pubB']);
  });

  it('drops the internal notes annotation entirely', () => {
    const out = scrubForPublic(subject, pub);
    expect(out.notes).toBeUndefined();
    expect('notes' in out).toBe(false);
  });

  it('never leaks a non-public name anywhere in the serialized record', () => {
    const json = JSON.stringify(scrubForPublic(subject, pub));
    expect(json).not.toContain('secretX');
  });

  it('leaves an all-public record intact', () => {
    const allPublic = rec('pubA', {
      related: ['pubB'],
      neighbors: [{ name: 'pubB', score: 0.9, tag_overlap: ['x'], hand_related: true }]
    });
    const out = scrubForPublic(allPublic, pub);
    expect(out.related).toEqual(['pubB']);
    expect(out.neighbors).toHaveLength(1);
  });
});

describe('redactNames (public free text)', () => {
  it('replaces whole-word internal names, leaves substrings and generic words alone', async () => {
    const { redactNames } = await import('./views.js');
    expect(redactNames('MIDI/OSC-bridged with marjoram.', ['marjoram'])).toBe(
      'MIDI/OSC-bridged with a private project.'
    );
    expect(redactNames('theatre and theater-goers', ['marjoram'])).toBe(
      'theatre and theater-goers'
    );
    expect(redactNames('Marjoram drives the lights', ['marjoram'])).toBe(
      'a private project drives the lights'
    );
    // GENERIC_NAMES (merge.js) are ordinary words every gate ignores; anything else is redacted
    expect(redactNames('see the release notes', ['notes'])).toBe('see the release notes');
    expect(redactNames('costs from forge', ['forge'])).toBe('costs from a private project');
  });
});

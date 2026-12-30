import { describe, expect, it } from 'vitest';
import { emptyFacets, facetCounts, filterProjects } from './filter.js';
import type { ProjectRecord } from './types.js';

const rec = (over: Partial<ProjectRecord>): ProjectRecord => ({
  name: 'p',
  path: 'p',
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

const sample: ProjectRecord[] = [
  rec({ name: 'moot', stack: 'rust', kind: 'orchestrator', domains: ['llm'], ml_bound: true }),
  rec({
    name: 'basil-app',
    stack: 'dart',
    kind: 'app',
    domains: ['travel'],
    ml_bound: true,
    runtime: 'mobile'
  }),
  rec({
    name: 'marigold',
    stack: 'elixir',
    kind: 'web-service',
    domains: ['finance'],
    blurb: 'bookkeeping ledger'
  })
];

describe('filterProjects', () => {
  it('returns everything with no facets and no query', () => {
    expect(filterProjects(sample, emptyFacets())).toHaveLength(3);
  });

  it('filters by a single-value axis', () => {
    const out = filterProjects(sample, { ...emptyFacets(), stack: ['rust'] });
    expect(out.map((p) => p.name)).toEqual(['moot']);
  });

  it('ORs within an axis', () => {
    const out = filterProjects(sample, { ...emptyFacets(), stack: ['rust', 'dart'] });
    expect(out.map((p) => p.name).sort()).toEqual(['basil-app', 'moot']);
  });

  it('ANDs across axes', () => {
    const out = filterProjects(sample, { ...emptyFacets(), stack: ['dart'], ml_bound: ['true'] });
    expect(out.map((p) => p.name)).toEqual(['basil-app']);
  });

  it('matches array-valued domain facet', () => {
    const out = filterProjects(sample, { ...emptyFacets(), domains: ['finance'] });
    expect(out.map((p) => p.name)).toEqual(['marigold']);
  });

  it('text query searches name and blurb', () => {
    expect(filterProjects(sample, emptyFacets(), 'bookkeeping').map((p) => p.name)).toEqual([
      'marigold'
    ]);
    expect(filterProjects(sample, emptyFacets(), 'MOOT').map((p) => p.name)).toEqual(['moot']);
  });
});

describe('facetCounts', () => {
  it('tallies values per axis', () => {
    const c = facetCounts(sample);
    expect(c.stack).toEqual({ rust: 1, dart: 1, elixir: 1 });
    expect(c.ml_bound).toEqual({ true: 2 });
    expect(c.domains).toEqual({ llm: 1, travel: 1, finance: 1 });
  });

  it('omits undefined optional fields', () => {
    const c = facetCounts(sample);
    expect(c.runtime).toEqual({ mobile: 1 });
  });
});

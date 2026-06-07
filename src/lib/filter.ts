// Pure faceted-filter + facet-count helpers. Used both by the home page (client-side, for a
// snappy facet experience over the loaded record set) and by the vitest suite.

import type { Facets, FacetCounts, ProjectRecord } from './types.js';

/** The facet axes, in display order. Keep in sync with the Facets type. */
export const FACET_AXES: (keyof Facets)[] = [
  'stack',
  'kind',
  'status',
  'domains',
  'language',
  'runtime',
  'ml_bound',
  'at_protocol'
];

/** Human labels for the axes. */
export const FACET_LABELS: Record<keyof Facets, string> = {
  stack: 'Stack',
  kind: 'Kind',
  status: 'Status',
  domains: 'Domain',
  language: 'Language',
  runtime: 'Runtime',
  ml_bound: 'ML-bound',
  at_protocol: 'AT Protocol'
};

export function emptyFacets(): Facets {
  return {
    stack: [],
    kind: [],
    status: [],
    domains: [],
    language: [],
    runtime: [],
    ml_bound: [],
    at_protocol: []
  };
}

/** The values a single project contributes to one facet axis (always an array). */
function axisValues(p: ProjectRecord, axis: keyof Facets): string[] {
  switch (axis) {
    case 'domains':
      return p.domains ?? [];
    case 'ml_bound':
      return p.ml_bound === undefined ? [] : [String(p.ml_bound)];
    case 'at_protocol':
      return p.at_protocol === undefined ? [] : [String(p.at_protocol)];
    default: {
      const v = p[axis];
      return v === undefined || v === null ? [] : [String(v)];
    }
  }
}

/** Does a project satisfy one axis? Empty selection = no constraint; otherwise OR within the axis. */
function matchesAxis(p: ProjectRecord, axis: keyof Facets, selected: string[]): boolean {
  if (selected.length === 0) return true;
  const values = axisValues(p, axis);
  return selected.some((s) => values.includes(s));
}

function matchesQuery(p: ProjectRecord, q: string): boolean {
  if (!q) return true;
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  const hay = [p.name, p.blurb, p.stack, p.kind, ...(p.domains ?? [])].join(' ').toLowerCase();
  return hay.includes(needle);
}

/** Filter records by active facets (AND across axes, OR within an axis) and a text query. */
export function filterProjects(
  records: ProjectRecord[],
  facets: Facets,
  query = ''
): ProjectRecord[] {
  return records.filter(
    (p) =>
      matchesQuery(p, query) && FACET_AXES.every((axis) => matchesAxis(p, axis, facets[axis]))
  );
}

/** Count, per axis, how many records carry each value. Drives the sidebar tallies. */
export function facetCounts(records: ProjectRecord[]): FacetCounts {
  const counts = Object.fromEntries(FACET_AXES.map((a) => [a, {}])) as FacetCounts;
  for (const p of records) {
    for (const axis of FACET_AXES) {
      for (const value of axisValues(p, axis)) {
        counts[axis][value] = (counts[axis][value] ?? 0) + 1;
      }
    }
  }
  return counts;
}

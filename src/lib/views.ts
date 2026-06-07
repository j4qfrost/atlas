// Pure shaping helpers for the detail and groups pages. Kept out of the +page.server.ts load
// functions so they can be unit-tested without the SvelteKit runtime.

import type { Neighbor, ProjectRecord } from './types.js';

/** A neighbour enriched with the target record (when it exists in the current view). */
export interface ResolvedNeighbor extends Neighbor {
  stack: string | null;
  kind: string | null;
  present: boolean; // false when the neighbour is filtered out of the current view
}

/** Resolve a project's neighbours against the visible record set. */
export function resolveNeighbors(
  neighbors: Neighbor[],
  byName: Map<string, ProjectRecord>
): ResolvedNeighbor[] {
  return neighbors.map((n) => {
    const rec = byName.get(n.name);
    return {
      ...n,
      stack: rec?.stack ?? null,
      kind: rec?.kind ?? null,
      present: Boolean(rec)
    };
  });
}

export interface GroupView {
  label: string;
  cohesion: number;
  members: ProjectRecord[];
}

/**
 * Reconstruct the orchestration groups from the per-record group field, keeping only members
 * present in the supplied (view-filtered) record set. Sorted by cohesion desc; members by name.
 */
export function buildGroups(records: ProjectRecord[]): GroupView[] {
  const map = new Map<string, GroupView>();
  for (const r of records) {
    if (!r.group) continue;
    const g = map.get(r.group.label) ?? {
      label: r.group.label,
      cohesion: r.group.cohesion,
      members: []
    };
    g.members.push(r);
    map.set(r.group.label, g);
  }
  return [...map.values()]
    .map((g) => ({ ...g, members: g.members.sort((a, b) => a.name.localeCompare(b.name)) }))
    .sort((a, b) => b.cohesion - a.cohesion || a.label.localeCompare(b.label));
}

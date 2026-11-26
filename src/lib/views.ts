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

/**
 * Scrub a record for the PUBLIC view so it never leaks the NAME of a non-public project through a
 * cross-reference. `computeVisibility` gates which projects appear as cards + routes, but every
 * record still carries `neighbours` / `related[]` / `notes` that may name internal or confidential
 * projects — and the homepage embeds the full record set as JSON for client-side search, so those
 * names would ship to the browser even though they're never rendered as a card. Drop any
 * neighbour/related pointing outside `publicNames`, and drop the internal `notes` annotation.
 */
export function scrubForPublic(
  p: ProjectRecord,
  publicNames: Set<string>,
  internalNames: readonly string[] = []
): ProjectRecord {
  // Omit `notes` entirely (an internal annotation) and keep only public cross-references.
  const { notes: _notes, ...rest } = p;
  return {
    ...rest,
    blurb: redactNames(p.blurb, internalNames),
    neighbors: p.neighbors.filter((n) => publicNames.has(n.name)),
    related: p.related.filter((r) => publicNames.has(r))
  };
}

// Internal project names that are also ordinary English words — redacting them would mangle prose.
const GENERIC = new Set(['notes', 'forge']);

/**
 * Free text (the blurb) can name a sibling project. Visibility is decided by the remotes, so a
 * project can turn public while its text still mentions a private one ("MIDI/OSC-bridged with
 * marjoram") — replace whole-word internal names with a neutral phrase.
 */
export function redactNames(text: string, internalNames: readonly string[]): string {
  let out = text;
  for (const n of internalNames) {
    if (GENERIC.has(n)) continue;
    const re = new RegExp(`(^|[^a-z0-9_-])${n.replace(/[-]/g, '\\-')}(?=$|[^a-z0-9_-])`, 'gi');
    out = out.replace(re, '$1a private project');
  }
  return out;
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

// Pure normalization pipeline: merge the four ~/Projects metadata sources into the single
// ProjectRecord[] the app renders. Written as plain ESM JavaScript (with JSDoc types) so the
// node sync script can import it directly — no transpile step — while the SvelteKit app and the
// vitest suite import the very same functions. Keep this module free of node/SvelteKit imports.

/**
 * @typedef {import('./types').RawProject} RawProject
 * @typedef {import('./types').YmlTag} YmlTag
 * @typedef {import('./types').Neighbor} Neighbor
 * @typedef {import('./types').Group} Group
 * @typedef {import('./types').ProjectRecord} ProjectRecord
 * @typedef {import('./types').Visibility} Visibility
 */

/** Projects that must never appear in the public view regardless of their tags. */
export const CONFIDENTIAL = new Set(['private-docs']);

/** Tailnet Forgejo web base (per INFRASTRUCTURE.md). */
export const FORGEJO_WEB_BASE = 'https://snowman.example.ts.net:8443/j4qfrost';

const TOP_NEIGHBORS = 8;

/**
 * Decide whether a project may appear in the public-facing view.
 *
 * Public iff: it has a filter-layer entry marked `public: true`, it is `scope: originated`
 * (we never publicly showcase forks/mirrors — see the originated-vs-forked rule), its status
 * is not `deprecated`, and it is not on the confidential denylist. A project with no yml entry
 * defaults to internal (safe default — opt in, never opt out).
 *
 * @param {RawProject} raw
 * @param {YmlTag | undefined} yml
 * @returns {Visibility}
 */
export function computeVisibility(raw, yml) {
  if (CONFIDENTIAL.has(raw.name)) return 'internal';
  if (!yml) return 'internal';
  if (yml.public !== true) return 'internal';
  if (yml.scope !== 'originated') return 'internal';
  if (raw.status === 'deprecated' || yml.status === 'archived') return 'internal';
  return 'public';
}

/**
 * Merge the semantic layer (project-tags.json), filter layer (projects-tags.yml), and the
 * precomputed neighbours + groups into the rendered ProjectRecord[].
 *
 * @param {object} sources
 * @param {RawProject[]} sources.raw            project-tags.json `.projects`
 * @param {Record<string, YmlTag>} sources.yml  parsed projects-tags.yml
 * @param {Record<string, Neighbor[]>} sources.neighbors  .project-index/neighbors.json
 * @param {Group[]} sources.groups              .project-index/groups.json
 * @returns {ProjectRecord[]} sorted by name
 */
export function mergeProjects({ raw, yml, neighbors, groups }) {
  // name -> { label, cohesion } from the k-means groups
  /** @type {Record<string, { label: string; cohesion: number }>} */
  const groupOf = {};
  for (const g of groups) {
    for (const member of g.members) {
      groupOf[member] = { label: g.label, cohesion: g.cohesion };
    }
  }

  return raw
    .map((p) => {
      const tag = yml[p.name];
      /** @type {ProjectRecord} */
      const record = {
        name: p.name,
        path: p.path,
        stack: p.stack,
        kind: p.kind,
        status: p.status,
        blurb: p.blurb,
        domains: p.domains ?? [],
        substrates: p.substrates ?? [],
        related: p.related ?? [],
        language: tag?.language,
        type: tag?.type,
        runtime: tag?.runtime,
        scope: tag?.scope,
        ml_bound: tag?.ml_bound,
        at_protocol: tag?.at_protocol,
        public: tag?.public,
        notes: tag?.notes,
        visibility: computeVisibility(p, tag),
        neighbors: (neighbors[p.name] ?? []).slice(0, TOP_NEIGHBORS),
        group: groupOf[p.name] ?? null,
        repo: {
          forgejo: `${FORGEJO_WEB_BASE}/${p.name}`,
          // GitHub presence varies and is refined later by the live Forgejo integration;
          // left null in the static snapshot to avoid dead links.
          github: null
        }
      };
      return record;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

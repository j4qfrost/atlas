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

/**
 * Absolute base dir whose subprojects this atlas instance maps. Must match the host the forge
 * ledger runs on (both are snowman), because a session's `project_root` is the absolute cwd
 * dir-slug. Override via the second arg of {@link projectForRoot} if the host ever differs.
 */
export const PROJECTS_DIR = '/home/frosty/Projects';

/**
 * Encoding-agnostic key for a dir-slug or filesystem path. Mirrors the forge ledger's
 * `share_links.normalize_slug`: collapse every run of non-alphanumerics to a single `-` and
 * lowercase. A session's `project_root` is `path.parent.name` (the Claude Code session-dir
 * name); Claude's exact handling of `_`/case is not worth depending on, so normalizing both the
 * slug and the project path the same way makes them comparable either way.
 *
 * @param {string} s
 * @returns {string}
 */
export function normalizeSlug(s) {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * The project a ledger session belongs to, matched by its `project_root` dir-slug, or undefined.
 *
 * @param {string | null | undefined} root  a session's project_root
 * @param {ProjectRecord[]} projects         candidate projects (pass only public ones to gate)
 * @param {string} [projectsDir]
 * @returns {ProjectRecord | undefined}
 */
export function projectForRoot(root, projects, projectsDir = PROJECTS_DIR) {
  if (!root) return undefined;
  const key = normalizeSlug(root);
  return projects.find((p) => normalizeSlug(`${projectsDir}/${p.path}`) === key);
}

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

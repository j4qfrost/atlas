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
 * @returns {ProjectRecord | undefined}
 */
export function projectForRoot(root, projects) {
  if (!root) return undefined;
  const key = normalizeSlug(root);
  return projects.find((p) => normalizeSlug(`${PROJECTS_DIR}/${p.path}`) === key);
}

/**
 * Internal project names that are also ordinary words, so every leak gate and redactor ignores
 * them (one list: the gates used to disagree about `forge`). Keep it minimal — each entry is a
 * name the gates will let through.
 */
export const GENERIC_NAMES = new Set(['notes']);

/**
 * Whole-word, case-insensitive match of any of `names` (project slugs) in free text — the one
 * rule every leak gate and redactor shares. Group 1 is the character before the name; nothing
 * after it is consumed. An empty list matches nothing.
 * @param {readonly string[]} names
 * @param {string} [flags]
 * @returns {RegExp}
 */
export function namesRe(names, flags = 'i') {
  if (!names.length) return /(?!)/;
  const alt = names.map((n) => RegExp.escape(n)).join('|');
  return new RegExp(`(^|[^a-z0-9_-])(?:${alt})(?=$|[^a-z0-9_-])`, flags);
}

/**
 * Normalize a git remote URL to its GitHub web URL, or null when it isn't a github.com remote.
 * Handles scp-style (git@github.com:o/r.git), ssh:// and https:// forms.
 * @param {string} url
 * @returns {string | null}
 */
export function githubUrlFromRemote(url) {
  const m = url
    .trim()
    .match(
      /^(?:git@github\.com:|(?:ssh:\/\/git@|https?:\/\/(?:[^@/]+@)?)github\.com[:/])([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/
    );
  return m ? `https://github.com/${m[1]}/${m[2]}` : null;
}

/**
 * First github.com remote in a .git/config body (prefers a remote named "github", then
 * "origin", then any), as a web URL — or null.
 * @param {string} gitConfig
 * @returns {string | null}
 */
export function githubFromGitConfig(gitConfig) {
  /** @type {Record<string, string>} */
  const remotes = {};
  let current = null;
  for (const line of gitConfig.split('\n')) {
    const sec = line.match(/^\s*\[remote "([^"]+)"\]/);
    if (sec) current = sec[1];
    else if (/^\s*\[/.test(line)) current = null;
    else if (current) {
      const u = line.match(/^\s*url\s*=\s*(.+)$/);
      if (u) remotes[current] = u[1];
    }
  }
  const order = ['github', 'origin', ...Object.keys(remotes)];
  for (const name of order) {
    const url = remotes[name] && githubUrlFromRemote(remotes[name]);
    if (url) return url;
  }
  return null;
}

/** Forgejo web base for repo links (the public git host). */
export const FORGEJO_WEB_BASE = 'https://git.legionofweird.dev/j4qfrost';

const TOP_NEIGHBORS = 8;

/**
 * Decide whether a project may appear in the public-facing view.
 *
 * Public/private is NOT configured here: the source of truth is Forgejo. `readable` is
 * whether an anonymous visitor can read the project's Forgejo repo (resolved by
 * `pnpm sync` → scripts/public-check.mjs). On top of that, atlas applies its own SHOWCASE
 * policy: only `scope: originated` work (never forks/mirrors — the originated-vs-forked rule),
 * not deprecated/archived, not on the confidential denylist. A project with no yml entry, or
 * whose readability is unknown, defaults to internal (fail closed).
 *
 * @param {RawProject} raw
 * @param {YmlTag | undefined} yml
 * @param {boolean | undefined} readable  source anonymously readable on a remote?
 * @param {readonly string[]} [confidential]  names that never go public
 * @returns {Visibility}
 */
export function computeVisibility(raw, yml, readable, confidential = []) {
  if (readable !== true) return 'internal';
  if (!isShowcaseCandidate(raw, yml, confidential)) return 'internal';
  return 'public';
}

/**
 * The showcase policy alone (no remote facts): could this project be public if its source is?
 * Sync uses it to probe only candidates' remotes.
 *
 * @param {RawProject} raw
 * @param {YmlTag | undefined} yml
 * @param {readonly string[]} [confidential]
 */
export function isShowcaseCandidate(raw, yml, confidential = []) {
  if (confidential.includes(raw.name)) return false;
  if (!yml) return false;
  if (yml.scope !== 'originated') return false;
  if (raw.status === 'deprecated' || yml.status === 'archived') return false;
  return true;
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
 * @param {Record<string, string>} [sources.github]  name → GitHub web URL (from each checkout's git remotes)
 * @param {Record<string, boolean>} [sources.readable]  name → source anonymously readable on a remote
 * @param {readonly string[]} [sources.confidential]  names that never go public
 * @returns {ProjectRecord[]} sorted by name
 */
export function mergeProjects({
  raw,
  yml,
  neighbors,
  groups,
  github = {},
  readable = {},
  confidential = []
}) {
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
        // Fact: is the source anonymously readable? Probed live by sync for showcase candidates;
        // for the rest (forks, deprecated…) the yml flag, itself generated from the same remote
        // check (projects-meta .project-index/remote_visibility.py). Never decides visibility.
        public: readable[p.name] ?? tag?.public === true,
        notes: tag?.notes,
        visibility: computeVisibility(p, tag, readable[p.name], confidential),
        neighbors: (neighbors[p.name] ?? []).slice(0, TOP_NEIGHBORS),
        group: groupOf[p.name] ?? null,
        repo: {
          forgejo: `${FORGEJO_WEB_BASE}/${p.name}`,
          // From the project's own git remotes at sync time (githubUrlFromRemote); null when the
          // checkout has no github.com remote, so no dead links.
          github: github[p.name] ?? null
        }
      };
      return record;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

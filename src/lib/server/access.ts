// Authorization: what one viewer may see and edit, with Forgejo as the source of truth.
//
// Every atlas resource maps to a Forgejo repository:
//   project <p>             → the repo in its `repo.forgejo` URL (e.g. j4qfrost/moot)
//   namespace portfolio|ideas → the namespace repo (ATLAS_NAMESPACE_REPO, default atlas-data)
//   owner surfaces (workspace notes, resumes, private reports, migration tracker)
//                           → `admin` on the namespace repo
//
// A viewer's level on a repo is exactly what Forgejo grants that account — owner, collaborator,
// or member of an org team that has the repo — so individual and organization grants are managed
// in Forgejo (repo Settings → Collaborators, org Teams) and atlas picks them up within the cache
// TTL. Public projects are readable by everyone, signed in or not.
//
//   none  → hidden (404)
//   read  → listed, project page, diagrams
//   write → also edit that project's diagrams in the studio (commits open a PR)
//   admin → write, plus (on the namespace repo) the owner-only surfaces
//
// Permissions are resolved with the viewer's OWN OAuth token (scopes read:user and read:repository) via
// GET /user/repos, which returns every repo the account can reach (owned, collaborator, team,
// org) with its `permissions`. atlas holds no admin token and never sees more than the viewer can.
//
// Break-glass: ATLAS_AUTH_ALLOW accounts (and the non-OAuth `pnpm dev` / ATLAS_VIEW=internal
// mode) are site admins — admin on everything. That keeps GitHub/Discord sign-in useful for the
// owner, whose identities don't map to Forgejo permissions.

import type { ProjectRecord } from '../types.js';

export type Level = 'none' | 'read' | 'write' | 'admin';

const RANK: Record<Level, number> = { none: 0, read: 1, write: 2, admin: 3 };
export const atLeast = (have: Level, want: Level) => RANK[have] >= RANK[want];
export const maxLevel = (a: Level, b: Level): Level => (RANK[a] >= RANK[b] ? a : b);

/** Forgejo's per-repo permission flags, as /user/repos and /repos/{o}/{r} return them. */
export interface RepoPermissions {
  admin?: boolean;
  push?: boolean;
  pull?: boolean;
}

export function levelOf(p: RepoPermissions | undefined | null): Level {
  if (!p) return 'none';
  if (p.admin) return 'admin';
  if (p.push) return 'write';
  if (p.pull) return 'read';
  return 'none';
}

/** `owner/repo` (lower-cased) from a Forgejo web URL, or null. */
export function repoSlug(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parts = new URL(url).pathname
      .replace(/\.git$/, '')
      .split('/')
      .filter(Boolean);
    if (parts.length < 2) return null;
    return `${parts[parts.length - 2]}/${parts[parts.length - 1]}`.toLowerCase();
  } catch {
    return null;
  }
}

/** The repo that governs the portfolio/ideas namespaces and the owner-only surfaces. */
export function namespaceRepo(): string {
  return (
    process.env.ATLAS_NAMESPACE_REPO?.trim() ||
    process.env.ATLAS_STUDIO_REPO?.trim() ||
    'j4qfrost/atlas-data'
  ).toLowerCase();
}

/**
 * One viewer's resolved grants. Immutable; built once per request by the hook.
 *  - `site`: 'admin' = everything (break-glass / dev), 'none' = only what `repos` grants.
 *  - `repos`: `owner/repo` → level, straight from Forgejo.
 */
export class Access {
  constructor(
    readonly site: 'admin' | 'none',
    readonly repos: ReadonlyMap<string, Level> = new Map(),
    readonly signedIn = false,
    /** Forgejo marks the account restricted (it sees only what it was explicitly given) */
    readonly restricted = false
  ) {}

  static anonymous(): Access {
    return new Access('none');
  }

  static siteAdmin(signedIn = true): Access {
    return new Access('admin', new Map(), signedIn);
  }

  get isSiteAdmin(): boolean {
    return this.site === 'admin';
  }

  repo(slug: string | null): Level {
    if (this.site === 'admin') return 'admin';
    if (!slug) return 'none';
    return this.repos.get(slug.toLowerCase()) ?? 'none';
  }

  /** Level on a project: its Forgejo grant, floored at `read` when the project is public. */
  project(p: Pick<ProjectRecord, 'visibility' | 'repo'>): Level {
    const granted = this.repo(repoSlug(p.repo?.forgejo));
    return p.visibility === 'public' ? maxLevel(granted, 'read') : granted;
  }

  /** Level on the portfolio/ideas namespaces (cross-project maps, planning). Never public. */
  namespace(): Level {
    return this.repo(namespaceRepo());
  }

  /** Owner-only surfaces: workspace notes, resumes, private reports, the migration tracker. */
  get owner(): boolean {
    return atLeast(this.namespace(), 'admin');
  }

  /** Can see anything beyond the public portfolio (drives the header badge + cache headers). */
  get beyondPublic(): boolean {
    if (this.site === 'admin') return true;
    for (const l of this.repos.values()) if (l !== 'none') return true;
    return false;
  }

  /** Can edit at least one owner's diagrams (studio nav entry). */
  get anyWrite(): boolean {
    if (this.site === 'admin') return true;
    for (const l of this.repos.values()) if (atLeast(l, 'write')) return true;
    return false;
  }
}

// ── Forgejo permission resolver ──────────────────────────────────────────────────────────────

export interface ForgejoRepo {
  full_name?: string;
  permissions?: RepoPermissions;
}

/** What Forgejo says about one account. */
export interface Grants {
  levels: Map<string, Level>;
  restricted: boolean;
}
const noGrants = (): Grants => ({ levels: new Map(), restricted: true });

/** Thrown when Forgejo rejects the token (expired / revoked) — the caller may refresh. */
export class TokenRejected extends Error {}

const forgejoApi = () =>
  `${(
    process.env.ATLAS_OAUTH_FORGEJO_INTERNAL_URL ?? process.env.ATLAS_OAUTH_FORGEJO_URL ?? ''
  ).replace(/\/+$/, '')}/api/v1`;

const PAGE = 50;
const MAX_PAGES = 40; // 2,000 repos — far beyond any one account here

/**
 * Every repo the token's account can reach, with its level. Owned, collaborator, org-team and
 * org-member repos are all included (Forgejo's ListMyRepos), so org grants need no extra calls.
 */
export async function fetchRepoLevels(
  token: string,
  fetchImpl: typeof fetch = fetch
): Promise<Map<string, Level>> {
  const out = new Map<string, Level>();
  for (let page = 1; page <= MAX_PAGES; page++) {
    const r = await fetchImpl(`${forgejoApi()}/user/repos?limit=${PAGE}&page=${page}`, {
      headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
      signal: AbortSignal.timeout(10_000)
    });
    if (r.status === 401 || r.status === 403) throw new TokenRejected(`forgejo: ${r.status}`);
    if (!r.ok) throw new Error(`forgejo /user/repos: ${r.status}`);
    const batch = (await r.json()) as ForgejoRepo[];
    for (const repo of batch) {
      if (!repo.full_name) continue;
      const l = levelOf(repo.permissions);
      if (l !== 'none') out.set(repo.full_name.toLowerCase(), l);
    }
    if (batch.length < PAGE) break;
  }
  return out;
}

/** The account's `restricted` setting; anything but an explicit false counts as restricted. */
export async function fetchRestricted(
  token: string,
  fetchImpl: typeof fetch = fetch
): Promise<boolean> {
  const r = await fetchImpl(`${forgejoApi()}/user`, {
    headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
    signal: AbortSignal.timeout(10_000)
  });
  if (r.status === 401 || r.status === 403) throw new TokenRejected(`forgejo: ${r.status}`);
  if (!r.ok) throw new Error(`forgejo /user: ${r.status}`);
  return ((await r.json()) as { restricted?: boolean }).restricted !== false;
}

export async function fetchGrants(token: string): Promise<Grants> {
  const [levels, restricted] = await Promise.all([fetchRepoLevels(token), fetchRestricted(token)]);
  return { levels, restricted };
}

interface Cached {
  at: number;
  grants: Grants;
}

const cache = new Map<string, Cached>();
const pending = new Map<string, Promise<Grants>>();
/** after a failed lookup, don't ask Forgejo again for this long (every page view would wait) */
const RETRY = 15_000;
const retryAt = new Map<string, number>();

/** How long a resolved grant set is trusted before Forgejo is asked again (seconds). */
export const accessTtl = () => Number(process.env.ATLAS_ACCESS_TTL ?? 60) * 1000;
/** If Forgejo is unreachable (not a rejection), keep the last good grants this long. */
const STALE_OK = 15 * 60 * 1000;

/**
 * Grants for `key` (a stable user key), cached for {@link accessTtl}. Concurrent misses share one
 * Forgejo round-trip. A network failure serves the last good grants for up to 15 minutes, then
 * none; a rejected token always propagates (TokenRejected) so the caller can refresh or sign out.
 */
export async function cachedGrants(
  key: string,
  load: () => Promise<Grants>,
  now = Date.now()
): Promise<Grants> {
  const hit = cache.get(key);
  if (hit && now - hit.at < accessTtl()) return hit.grants;
  const stale = () => (hit && now - hit.at < STALE_OK ? hit.grants : noGrants());
  if ((retryAt.get(key) ?? 0) > now) return stale();
  const running = pending.get(key);
  if (running) return running;
  const job = (async () => {
    try {
      const grants = await load();
      cache.set(key, { at: Date.now(), grants });
      retryAt.delete(key);
      return grants;
    } catch (e) {
      if (e instanceof TokenRejected) {
        cache.delete(key);
        throw e;
      }
      console.warn(
        `[access] forgejo lookup failed for ${key}:`,
        e instanceof Error ? e.message : e
      );
      retryAt.set(key, now + RETRY);
      return stale();
    } finally {
      pending.delete(key);
    }
  })();
  pending.set(key, job);
  return job;
}

/** Forget a user's grants (sign-out, or a test). */
export function dropCachedAccess(key?: string): void {
  if (key === undefined) {
    cache.clear();
    retryAt.clear();
  } else {
    cache.delete(key);
    retryAt.delete(key);
  }
}

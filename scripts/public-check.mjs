// Source of truth for public vs private: the REMOTES. A project's source is "readable" when an
// anonymous visitor can read it on its GitHub repo or its Forgejo repo — the same check
// projects-meta's .project-index/remote_visibility.py runs to regenerate the `public:` field in
// projects-tags.yml (and from it the ABAC sensitivity). There is no hand-set flag to drift: on
// 2026-11-26 seven projects were flagged public while every remote was private, and moot was
// flagged private while its Forgejo repo was world-readable.
//
// Fail closed: a project with no remote is not readable. If a remote can't be ASKED (network
// down, rate-limited, 5xx) sync aborts rather than guess.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const UA = 'atlas-sync (+public-visibility check)';

/**
 * Rate-limit-free fallback (anonymous GitHub API allows 60 req/h): `git ls-remote` the repo as
 * nobody — empty HOME, no system config, no credential helper or askpass — so the owner's
 * tokens/SSH rewrites can never make a private repo look public. Auth prompt / not found →
 * private; anything else (DNS, TLS, timeout) → unknown. Same rule as projects-meta's
 * .project-index/remote_visibility.py.
 * @returns {'public'|'private'|'unknown'}
 */
export function probeGit(api) {
  const gh = api.match(/^https:\/\/api\.github\.com\/repos\/([^/]+)\/([^/]+)$/);
  const fj = api.match(/^(https:\/\/[^/]+)\/api\/v1\/repos\/([^/]+)\/([^/]+)$/);
  const url = gh
    ? `https://github.com/${gh[1]}/${gh[2]}.git`
    : fj
      ? `${fj[1]}/${fj[2]}/${fj[3]}.git`
      : null;
  if (!url) return 'unknown';
  const home = mkdtempSync(join(tmpdir(), 'atlas-anon-git-'));
  try {
    const r = spawnSync(
      'git',
      ['-c', 'credential.helper=', 'ls-remote', '--exit-code', url, 'HEAD'],
      {
        env: {
          PATH: '/usr/bin:/bin',
          HOME: home,
          GIT_CONFIG_NOSYSTEM: '1',
          GIT_TERMINAL_PROMPT: '0',
          GIT_ASKPASS: '/bin/false',
          SSH_ASKPASS: '/bin/false'
        },
        encoding: 'utf8',
        timeout: 20_000
      }
    );
    if (r.status === 0 || r.status === 2) return 'public'; // 2 = readable, no HEAD ref
    return /could not read Username|Authentication failed|not found/i.test(r.stderr ?? '')
      ? 'private'
      : 'unknown';
  } catch {
    return 'unknown';
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

/**
 * Classify one URL fetched anonymously.
 * @returns {'public'|'private'|'unknown'}
 */
async function probe(url, fetchImpl) {
  try {
    const res = await fetchImpl(url, {
      headers: { 'user-agent': UA, accept: 'application/json' },
      redirect: 'follow',
      signal: AbortSignal.timeout(10_000)
    });
    // Anonymous API: a private repo is indistinguishable from a missing one (404).
    if (res.status === 404 || res.status === 401) return 'private';
    if (!res.ok) return 'unknown'; // 403 rate limit, 5xx, Cloudflare challenge…
    const body = await res.json().catch(() => null);
    if (!body || typeof body !== 'object') return 'unknown';
    return body.private === true || body.internal === true ? 'private' : 'public';
  } catch {
    return 'unknown';
  }
}

/** API URL for a repo web URL on github.com or a Forgejo/Gitea host; null if not parseable. */
export function apiUrl(webUrl) {
  let u;
  try {
    u = new URL(webUrl);
  } catch {
    return null;
  }
  const [owner, repo] = u.pathname
    .replace(/\.git$/, '')
    .split('/')
    .filter(Boolean);
  if (!owner || !repo) return null;
  if (u.hostname === 'github.com') return `https://api.github.com/repos/${owner}/${repo}`;
  return `${u.origin}/api/v1/repos/${owner}/${repo}`;
}

/**
 * Resolve readability for `projects` (merged ProjectRecords with `repo.github`/`repo.forgejo`).
 * Returns { readable: { name: boolean }, unknown: [{ name, urls }] }.
 */
export async function resolveReadable(projects, fetchImpl = fetch, gitImpl = probeGit) {
  const readable = {};
  const { downgrade, unknown } = await checkPublicReadable(
    projects.map((p) => ({ ...p, visibility: 'public' })),
    fetchImpl,
    gitImpl
  );
  const priv = new Set(downgrade.map((d) => d.name));
  const unk = new Set(unknown.map((u) => u.name));
  for (const p of projects) if (!unk.has(p.name)) readable[p.name] = !priv.has(p.name);
  return { readable, unknown };
}

/**
 * Check every project whose computed visibility is 'public'. Mutates nothing; returns
 *   { downgrade: [{ name, reason }], unknown: [{ name, urls }] }
 * `projects` are merged ProjectRecords (`repo.github`, `repo.forgejo`).
 */
export async function checkPublicReadable(projects, fetchImpl = fetch, gitImpl = probeGit) {
  const downgrade = [];
  const unknown = [];
  for (const p of projects) {
    if (p.visibility !== 'public') continue;
    const urls = [p.repo?.github, p.repo?.forgejo].filter(Boolean).map(apiUrl).filter(Boolean);
    if (!urls.length) {
      downgrade.push({ name: p.name, reason: 'no GitHub or Forgejo remote to verify' });
      continue;
    }
    const results = [];
    for (const url of urls) {
      let r = await probe(url, fetchImpl);
      if (r === 'unknown') r = gitImpl(url); // API rate-limited / 5xx → ask git instead
      results.push(r);
      if (r === 'public') break;
    }
    if (results.includes('public')) continue;
    if (results.includes('unknown')) unknown.push({ name: p.name, urls });
    else
      downgrade.push({
        name: p.name,
        reason: 'every remote is private or missing (anonymous 404)'
      });
  }
  return { downgrade, unknown };
}

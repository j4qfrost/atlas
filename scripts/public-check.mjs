// Source of truth for public vs private: the REMOTES. A project's source is "readable" when an
// anonymous visitor can read it on its GitHub repo or its Forgejo repo — the same check
// projects-meta's .project-index/remote_visibility.py runs to regenerate the `public:` field in
// projects-tags.yml (and from it the ABAC sensitivity). There is no hand-set flag to drift: on
// 2026-11-26 seven projects were flagged public while every remote was private, and moot was
// flagged private while its Forgejo repo was world-readable.
//
// Fail closed: a project with no remote is not readable. If a remote can't be ASKED (network
// down, rate-limited, 5xx) sync aborts rather than guess.

const UA = 'atlas-sync (+public-visibility check)';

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
export async function resolveReadable(projects, fetchImpl = fetch) {
  const readable = {};
  const { downgrade, unknown } = await checkPublicReadable(
    projects.map((p) => ({ ...p, visibility: 'public' })),
    fetchImpl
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
export async function checkPublicReadable(projects, fetchImpl = fetch) {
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
      const r = await probe(url, fetchImpl);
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

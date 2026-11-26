// Source of truth for public vs private: the REMOTES. A project's source is "readable" when an
// anonymous visitor can clone it from its GitHub repo or its Forgejo repo — the same check
// projects-meta's .project-index/remote_visibility.py runs to regenerate the `public:` field in
// projects-tags.yml (and from it the ABAC sensitivity). There is no hand-set flag to drift: on
// 2026-11-26 seven projects were flagged public while every remote was private, and moot was
// flagged private while its Forgejo repo was world-readable.
//
// The probe is one anonymous HTTPS GET of the git smart-HTTP ref advertisement — exactly the
// first request `git clone` makes — so it answers "can a stranger read this source?" directly:
//   200 + application/x-git-upload-pack-advertisement → public
//   401 / 404                                         → private (or missing — indistinguishable)
//   anything else (network, 5xx, 403, challenge page)  → unknown
// No process spawn and no git binary, no REST API (so no 60 req/h anonymous rate limit), no
// credentials: fetch sends none unless told to.
//
// Fail closed: a project with no remote is not readable. If a remote can't be ASKED, sync
// aborts rather than guess.

const UA = 'atlas-sync (+public-visibility check)';

/** `https://host/owner/repo` (any .git suffix stripped) for a repo web URL; null if unusable. */
export function repoBase(webUrl) {
  let u;
  try {
    u = new URL(webUrl);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  const [owner, repo] = u.pathname
    .replace(/\.git$/, '')
    .split('/')
    .filter(Boolean);
  if (!owner || !repo) return null;
  return `${u.origin}/${owner}/${repo}`;
}

/**
 * Can an anonymous client clone this repo?
 * @param {string} base  from repoBase()
 * @returns {Promise<'public'|'private'|'unknown'>}
 */
export async function probe(base, fetchImpl = fetch) {
  try {
    const res = await fetchImpl(`${base}.git/info/refs?service=git-upload-pack`, {
      headers: { 'user-agent': UA },
      redirect: 'follow', // renamed/transferred repos redirect
      credentials: 'omit',
      signal: AbortSignal.timeout(10_000)
    });
    await res.body?.cancel().catch(() => {}); // the ref list itself isn't needed
    if (res.status === 401 || res.status === 404) return 'private';
    const type = res.headers.get('content-type') ?? '';
    if (res.ok && type.includes('application/x-git-upload-pack-advertisement')) return 'public';
    return 'unknown'; // 5xx, 403, a Cloudflare challenge page served as 200 text/html, …
  } catch {
    return 'unknown';
  }
}

/**
 * Resolve readability for `projects` (merged ProjectRecords with `repo.github`/`repo.forgejo`).
 * Returns { readable: { name: boolean }, unknown: [{ name, urls }] } — projects whose remotes
 * couldn't be asked are left out of `readable` and listed in `unknown`.
 */
export async function resolveReadable(projects, fetchImpl = fetch) {
  const readable = {};
  const unknown = [];
  for (const p of projects) {
    const bases = [p.repo?.github, p.repo?.forgejo].filter(Boolean).map(repoBase).filter(Boolean);
    const results = [];
    for (const b of bases) {
      const r = await probe(b, fetchImpl);
      results.push(r);
      if (r === 'public') break;
    }
    if (results.includes('public')) readable[p.name] = true;
    else if (results.includes('unknown')) unknown.push({ name: p.name, urls: bases });
    else readable[p.name] = false; // every remote private/missing, or no remote at all
  }
  return { readable, unknown };
}

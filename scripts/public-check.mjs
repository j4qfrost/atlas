// Source of truth for public vs private: FORGEJO. A project is public only when an anonymous
// visitor can clone its Forgejo repo. Its GitHub repo never counts: a private Forgejo project with a
// public GitHub mirror stays private here (that OR rule exposed verbena until 2026-12-30).
// projects-meta's .project-index/remote_visibility.py applies the same rule to the `public:` field
// in projects-tags.yml. There is no hand-set flag to drift.
//
// The probe is one anonymous HTTPS GET of the git smart-HTTP ref advertisement — exactly the
// first request `git clone` makes — so it answers "can a stranger read this source?" directly:
//   200 + application/x-git-upload-pack-advertisement → public
//   401 / 404                                         → private (or missing — indistinguishable)
//   anything else (network, 5xx, 403, challenge page)  → unknown
// No process spawn and no git binary, no REST API (so no 60 req/h anonymous rate limit), no
// credentials: fetch sends none unless told to.
//
// Fail closed: a project with no Forgejo repo is not readable. If Forgejo can't be ASKED, sync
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
 * Resolve readability for `projects` (merged ProjectRecords with `repo.forgejo`).
 * Returns { readable: { name: boolean }, unknown: [{ name, urls }] } — projects whose Forgejo repo
 * couldn't be asked are left out of `readable` and listed in `unknown`.
 */
export async function resolveReadable(projects, fetchImpl = fetch) {
  const readable = {};
  const unknown = [];
  for (const p of projects) {
    const base = repoBase(p.repo?.forgejo);
    const r = base ? await probe(base, fetchImpl) : 'private';
    if (r === 'unknown') unknown.push({ name: p.name, urls: [base] });
    else readable[p.name] = r === 'public';
  }
  return { readable, unknown };
}

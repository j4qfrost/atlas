// Forgejo integration — live repo metadata for a project. v0.1 live integration.
// Anonymous viewing works without a token; FORGEJO_TOKEN is only needed for private repos.

import type { LiveStatus } from '$lib/types';
import { type IntegrationResult, fetchJson, ok } from './types.js';

const OWNER = 'j4qfrost';

/** GET a Forgejo API path for one of the portfolio's repos (env read per call). */
export function forgejoRepoApi<T>(name: string, path = ''): Promise<IntegrationResult<T>> {
  const base = process.env.FORGEJO_URL || 'https://git.legionofweird.dev';
  const headers: Record<string, string> = { accept: 'application/json' };
  if (process.env.FORGEJO_TOKEN) headers.authorization = `token ${process.env.FORGEJO_TOKEN}`;
  return fetchJson<T>(`${base}/api/v1/repos/${OWNER}/${name}${path}`, { headers });
}

type RepoData = NonNullable<LiveStatus['repo']>;

/** Repo status for `name`; fails (never throws) when Forgejo is unreachable / the repo is absent. */
export async function repoStatus(name: string): Promise<IntegrationResult<RepoData>> {
  const r = await forgejoRepoApi<{
    updated_at?: string;
    default_branch?: string;
    html_url?: string;
  }>(name);
  if (!r.ok) return r;
  return ok({
    online: true,
    last_commit_at: r.data.updated_at ?? null,
    last_commit_message: null, // refined by a future commits call; omitted to keep this to one request
    default_branch: r.data.default_branch ?? null,
    html_url: r.data.html_url ?? null
  });
}

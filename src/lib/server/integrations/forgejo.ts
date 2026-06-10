// Forgejo integration — live repo metadata for a project. v0.1 live integration.
// Anonymous viewing works without a token; FORGEJO_TOKEN is only needed for private repos.

import type { LiveStatus } from '$lib/types';
import { type IntegrationResult, fail, ok, safeFetch } from './types.js';

const FORGEJO_URL = process.env.FORGEJO_URL ?? 'https://snowman.example.ts.net:8443';
const FORGEJO_TOKEN = process.env.FORGEJO_TOKEN;
const OWNER = 'j4qfrost';

type RepoData = NonNullable<LiveStatus['repo']>;

/** Repo status for `name`; fails (never throws) when Forgejo is unreachable / the repo is absent. */
export async function repoStatus(name: string): Promise<IntegrationResult<RepoData>> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (FORGEJO_TOKEN) headers.authorization = `token ${FORGEJO_TOKEN}`;

  const res = await safeFetch(`${FORGEJO_URL}/api/v1/repos/${OWNER}/${name}`, { headers });
  if (!res) return fail('unreachable', true);
  if (!res.ok) return fail(`http ${res.status}`);
  try {
    const r = (await res.json()) as {
      updated_at?: string;
      default_branch?: string;
      html_url?: string;
    };
    return ok({
      online: true,
      last_commit_at: r.updated_at ?? null,
      last_commit_message: null, // refined by a future commits call; omitted to keep this to one request
      default_branch: r.default_branch ?? null,
      html_url: r.html_url ?? null
    });
  } catch {
    return fail('invalid json');
  }
}

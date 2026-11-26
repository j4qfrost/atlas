// Forgejo Actions integration — latest CI run status for a project. v0.1 live integration
// (one request: the repo's newest workflow run). Same host + token as the Forgejo integration;
// FORGEJO_TOKEN is needed for private repos.

import type { LiveStatus } from '$lib/types';
import { type IntegrationResult, fail, ok, safeFetch } from './types.js';

const OWNER = 'j4qfrost';

type CiData = NonNullable<LiveStatus['ci']>;

/** Latest CI status for `name`; fails (never throws) when Forgejo is unreachable / the repo is unknown. */
export async function ciStatus(name: string): Promise<IntegrationResult<CiData>> {
  const base = process.env.FORGEJO_URL || 'https://git.legionofweird.dev';
  const headers: Record<string, string> = { accept: 'application/json' };
  if (process.env.FORGEJO_TOKEN) headers.authorization = `token ${process.env.FORGEJO_TOKEN}`;

  const res = await safeFetch(`${base}/api/v1/repos/${OWNER}/${name}/actions/runs?limit=1`, {
    headers
  });
  if (!res) return fail('unreachable', true);
  if (!res.ok) return fail(`runs http ${res.status}`);
  try {
    const body = (await res.json()) as {
      workflow_runs?: { index_in_repo?: number; status?: string; html_url?: string }[];
    };
    const run = body.workflow_runs?.[0];
    if (!run) return ok({ online: true, status: null, build_number: null, html_url: null });
    return ok({
      online: true,
      status: run.status ?? null,
      build_number: run.index_in_repo ?? null,
      html_url: run.html_url ?? null
    });
  } catch {
    return fail('invalid json');
  }
}

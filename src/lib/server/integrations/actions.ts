// Forgejo Actions integration — latest CI run status for a project. v0.1 live integration
// (one request: the repo's newest workflow run). Same host + token as the Forgejo integration.

import type { LiveStatus } from '$lib/types';
import { forgejoRepoApi } from './forgejo.js';
import { type IntegrationResult, ok } from './types.js';

type CiData = NonNullable<LiveStatus['ci']>;
type Runs = { workflow_runs?: { index_in_repo?: number; status?: string; html_url?: string }[] };

/** Latest CI status for `name`; fails (never throws) when Forgejo is unreachable / the repo is unknown. */
export async function ciStatus(name: string): Promise<IntegrationResult<CiData>> {
  const r = await forgejoRepoApi<Runs>(name, '/actions/runs?limit=1');
  if (!r.ok) return r;
  const run = r.data.workflow_runs?.[0];
  return ok({
    online: true,
    status: run?.status ?? null,
    build_number: run?.index_in_repo ?? null,
    html_url: run?.html_url ?? null
  });
}

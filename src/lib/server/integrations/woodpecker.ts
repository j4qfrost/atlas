// Woodpecker integration — latest CI pipeline status for a project. v0.1 live integration
// (best-effort: looks the repo up by owner/name, then reads its most recent pipeline).

import type { LiveStatus } from '$lib/types';
import { type IntegrationResult, fail, ok, safeFetch } from './types.js';

const WOODPECKER_URL = process.env.WOODPECKER_URL ?? 'https://snowman.example.ts.net';
const WOODPECKER_TOKEN = process.env.WOODPECKER_TOKEN;
const OWNER = 'j4qfrost';

type CiData = NonNullable<LiveStatus['ci']>;

function authHeaders(): Record<string, string> {
  const h: Record<string, string> = { accept: 'application/json' };
  if (WOODPECKER_TOKEN) h.authorization = `Bearer ${WOODPECKER_TOKEN}`;
  return h;
}

/** Latest CI status for `name`; fails (never throws) when Woodpecker is unreachable / the repo is unknown. */
export async function ciStatus(name: string): Promise<IntegrationResult<CiData>> {
  const headers = authHeaders();

  const lookup = await safeFetch(`${WOODPECKER_URL}/api/repos/lookup/${OWNER}/${name}`, { headers });
  if (!lookup) return fail('unreachable', true);
  if (!lookup.ok) return fail(`lookup http ${lookup.status}`);
  let repoId: number | null = null;
  try {
    repoId = ((await lookup.json()) as { id?: number }).id ?? null;
  } catch {
    return fail('invalid lookup json');
  }
  if (repoId == null) return fail('repo unknown');

  const builds = await safeFetch(
    `${WOODPECKER_URL}/api/repos/${repoId}/pipelines?page=1&perPage=1`,
    { headers }
  );
  if (!builds) return fail('unreachable', true);
  if (!builds.ok) return fail(`pipelines http ${builds.status}`);
  try {
    const list = (await builds.json()) as { number?: number; status?: string }[];
    const b = Array.isArray(list) ? list[0] : null;
    if (!b) return ok({ online: true, status: null, build_number: null, html_url: null });
    return ok({
      online: true,
      status: b.status ?? null,
      build_number: b.number ?? null,
      html_url: b.number ? `${WOODPECKER_URL}/repos/${repoId}/pipeline/${b.number}` : null
    });
  } catch {
    return fail('invalid json');
  }
}

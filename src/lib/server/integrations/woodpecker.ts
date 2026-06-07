// Woodpecker integration — latest CI pipeline status for a project. v0.1 live integration
// (best-effort: looks the repo up by owner/name, then reads its most recent pipeline).

import type { LiveStatus } from '$lib/types';
import { safeFetch } from './types.js';

const WOODPECKER_URL = process.env.WOODPECKER_URL ?? 'https://snowman.example.ts.net';
const WOODPECKER_TOKEN = process.env.WOODPECKER_TOKEN;
const OWNER = 'j4qfrost';

type CiData = NonNullable<LiveStatus['ci']>;

function authHeaders(): Record<string, string> {
  const h: Record<string, string> = { accept: 'application/json' };
  if (WOODPECKER_TOKEN) h.authorization = `Bearer ${WOODPECKER_TOKEN}`;
  return h;
}

/** Latest CI status for `name`, or null when Woodpecker is unreachable / the repo is unknown. */
export async function ciStatus(name: string): Promise<CiData | null> {
  const headers = authHeaders();

  const lookup = await safeFetch(`${WOODPECKER_URL}/api/repos/lookup/${OWNER}/${name}`, { headers });
  if (!lookup || !lookup.ok) return null;
  let repoId: number | null = null;
  try {
    repoId = ((await lookup.json()) as { id?: number }).id ?? null;
  } catch {
    return null;
  }
  if (repoId == null) return null;

  const builds = await safeFetch(
    `${WOODPECKER_URL}/api/repos/${repoId}/pipelines?page=1&perPage=1`,
    { headers }
  );
  if (!builds || !builds.ok) return null;
  try {
    const list = (await builds.json()) as { number?: number; status?: string }[];
    const b = Array.isArray(list) ? list[0] : null;
    if (!b) return { online: true, status: null, build_number: null, html_url: null };
    return {
      online: true,
      status: b.status ?? null,
      build_number: b.number ?? null,
      html_url: b.number ? `${WOODPECKER_URL}/repos/${repoId}/pipeline/${b.number}` : null
    };
  } catch {
    return null;
  }
}

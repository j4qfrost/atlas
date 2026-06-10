// Forge session-cost ledger integration. Reads the forge ledger's read-only JSON API
// (forge/ledger/dashboard.py, bound to 127.0.0.1:8086 on snowman) server-side only — the
// dashboard is never exposed; atlas reaches it over loopback and renders sanitized cards.
// Degrades gracefully: every function resolves to an IntegrationResult and never throws.

import { type IntegrationResult, fail, ok, safeFetch } from './types.js';

const LEDGER_API = process.env.FORGE_LEDGER_API ?? 'http://127.0.0.1:8086';

export interface CostStat {
  total_usd: number;
  sessions: number;
  last_session_at: string | null;
}

/** One session row from the ledger API. Mirrors the `sessions` table columns we consume. */
export interface LedgerSession {
  session_id: string;
  project_root: string | null;
  headline: string | null;
  summary: string | null;
  theme: string | null;
  plan_slug: string | null;
  duration_secs: number | null;
  msg_count: number | null;
  tool_count: number | null;
  cost_usd: number | null;
  started_iso: string | null;
  closed_iso: string | null;
  last_event_iso: string | null;
  source: string | null;
}

// Session ids are uuids; refuse anything with path/query characters before composing a URL.
const ID_RE = /^[A-Za-z0-9_-]+$/;

/** A single session by id; fails when unreachable / not found / bad id. */
export async function sessionById(id: string): Promise<IntegrationResult<LedgerSession>> {
  if (!ID_RE.test(id)) return fail('invalid id');
  const res = await safeFetch(`${LEDGER_API}/api/sessions/${id}`);
  if (!res) return fail('unreachable', true);
  if (!res.ok) return fail(`http ${res.status}`);
  try {
    return ok((await res.json()) as LedgerSession);
  } catch {
    return fail('invalid json');
  }
}

/** Cumulative session cost for a project. Aggregated from the recent-sessions list. */
export async function costForProject(name: string): Promise<IntegrationResult<CostStat>> {
  const { publicProjects } = await import('$lib/server/data');
  const { normalizeSlug, PROJECTS_DIR } = await import('$lib/merge.js');
  const project = publicProjects().find((p) => p.name === name);
  if (!project) return fail('unknown project');
  const key = normalizeSlug(`${PROJECTS_DIR}/${project.path}`);

  const res = await safeFetch(`${LEDGER_API}/api/sessions`);
  if (!res) return fail('unreachable', true);
  if (!res.ok) return fail(`http ${res.status}`);
  try {
    const rows = (await res.json()) as LedgerSession[];
    const mine = rows.filter((r) => r.project_root && normalizeSlug(r.project_root) === key);
    if (!mine.length) return ok({ total_usd: 0, sessions: 0, last_session_at: null });
    return ok({
      total_usd: mine.reduce((s, r) => s + (r.cost_usd ?? 0), 0),
      sessions: mine.length,
      last_session_at:
        mine
          .map((r) => r.closed_iso ?? r.last_event_iso)
          .filter((x): x is string => Boolean(x))
          .sort()
          .at(-1) ?? null
    });
  } catch {
    return fail('invalid json');
  }
}

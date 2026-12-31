// Forge session-cost ledger integration. Reads the forge ledger's read-only JSON API
// (forge/ledger/dashboard.py, bound to 127.0.0.1:8086 on snowman) server-side only — the
// dashboard is never exposed; atlas reaches it over loopback and renders sanitized cards.
// Degrades gracefully: every function resolves to an IntegrationResult and never throws.

import { type IntegrationResult, fail, fetchJson } from './types.js';

// Empty string = no ledger: session cards answer 404.
const LEDGER_API = process.env.FORGE_LEDGER_API ?? 'http://127.0.0.1:8086';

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
  if (!LEDGER_API) return fail('not configured', true);
  return fetchJson<LedgerSession>(`${LEDGER_API}/api/sessions/${id}`);
}

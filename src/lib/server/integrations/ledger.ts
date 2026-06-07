// Forge session-cost ledger integration — STUB (v0.2). Will surface the cumulative Claude Code
// session cost + activity for a project from the forge ledger (~/infra/ci/forge-ledger/ledger.db,
// served at http://localhost:8086/api/sessions). Implements the Probe shape for drop-in wiring.

export interface CostStat {
  total_usd: number;
  sessions: number;
  last_session_at: string | null;
}

/** Cumulative session cost for a project, or null (not yet implemented). */
export async function costForProject(_name: string): Promise<CostStat | null> {
  return null;
}

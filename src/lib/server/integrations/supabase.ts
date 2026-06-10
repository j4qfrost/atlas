// Supabase integration — STUB (v0.2). Will persist user-facing platform state (pins/stars, notes,
// view-count analytics) in the self-hosted Supabase at ~/infra/supabase (PostgREST via Kong).
// Implements the Probe shape so it can back interactive features without re-plumbing the routes.

import { type IntegrationResult, fail } from './types.js';

export interface ProjectMeta {
  pinned: boolean;
  note: string | null;
  views: number;
}

/** Persisted user metadata for a project; always fails with `'stub'` (not yet implemented). */
export async function metaForProject(_name: string): Promise<IntegrationResult<ProjectMeta>> {
  return fail('stub');
}

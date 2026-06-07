// Supabase integration — STUB (v0.2). Will persist user-facing platform state (pins/stars, notes,
// view-count analytics) in the self-hosted Supabase at ~/infra/supabase (PostgREST via Kong).
// Implements the Probe shape so it can back interactive features without re-plumbing the routes.

export interface ProjectMeta {
  pinned: boolean;
  note: string | null;
  views: number;
}

/** Persisted user metadata for a project, or null (not yet implemented). */
export async function metaForProject(_name: string): Promise<ProjectMeta | null> {
  return null;
}

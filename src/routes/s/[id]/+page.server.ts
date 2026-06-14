// Public, shareable "accomplishment" card for one Claude Code session — the destination the
// forge Discord embeds (and LinkedIn pastes) link to. Self-gates to PUBLIC projects independent
// of ATLAS_VIEW: a private/confidential/unmappable session resolves to 404 and never renders.
// Deliberately surfaces only curated, public-safe data — the project's own blurb plus session
// activity metadata. No dollar cost; no raw prompt headline/summary.

import { publicProjectForRoot } from '$lib/server/data';
import { sessionById } from '$lib/server/integrations/ledger';
import { error } from '@sveltejs/kit';

export const load = async ({ params }) => {
  const result = await sessionById(params.id);
  if (!result.ok) throw error(404, 'no such session');
  const session = result.data;

  const project = publicProjectForRoot(session.project_root);
  if (!project) throw error(404, 'this session is not part of a shareable project');

  const when = session.closed_iso ?? session.last_event_iso ?? session.started_iso ?? null;

  return {
    id: session.session_id,
    card: {
      project: project.name,
      blurb: project.blurb,
      stack: project.stack,
      kind: project.kind,
      status: project.status,
      domains: project.domains.slice(0, 4),
      theme: session.theme,
      plan: session.plan_slug,
      when,
      msgs: session.msg_count ?? 0,
      tools: session.tool_count ?? 0,
      durationSecs: session.duration_secs ?? 0
    }
  };
};

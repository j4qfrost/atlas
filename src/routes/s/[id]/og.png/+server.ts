// Dynamic OG image for a session share card. Same public-project gate as the card page; falls
// back to the static default image when the ledger is unreachable or no font is available.

import { publicProjectForRoot } from '$lib/server/data';
import { sessionById } from '$lib/server/integrations/ledger';
import { renderCard } from '$lib/server/og';
import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
  const session = await sessionById(params.id);
  const project = session.ok ? publicProjectForRoot(session.data.project_root) : undefined;
  if (!project) redirect(302, '/og-default.png');

  const png = await renderCard({
    eyebrow: 'worked on',
    title: project.name,
    subtitle: project.stack,
    blurb: project.blurb
  });
  if (!png) redirect(302, '/og-default.png');

  return new Response(png, {
    headers: {
      'content-type': 'image/png',
      'cache-control': 'public, max-age=3600'
    }
  });
};

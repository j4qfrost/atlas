// Dynamic OG image for a project page. Gated to PUBLIC projects (independent of ATLAS_VIEW);
// non-public or unknown names fall back to the static default image.

import { publicProjects } from '$lib/server/data';
import { renderCard } from '$lib/server/og';
import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
  const project = publicProjects().find((p) => p.name === params.name);
  if (!project) redirect(302, '/og-default.png');

  const png = await renderCard({
    eyebrow: project.kind,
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

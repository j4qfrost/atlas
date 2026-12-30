// Dynamic OG image for a project page. Gated to PUBLIC projects (independent of ATLAS_VIEW);
// non-public or unknown names fall back to the static default image.

import { publicProjects } from '$lib/server/data';
import { cardResponse } from '$lib/server/og';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, request }) => {
  const project = publicProjects().find((p) => p.name === params.name);
  return cardResponse(project, project?.kind ?? '', request);
};

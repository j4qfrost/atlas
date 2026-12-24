import { error, redirect } from '@sveltejs/kit';
import { ownerKey, planFor } from '$lib/server/deployments';
import { beginGrant } from '$lib/server/cloudflareAuth';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ url, cookies }) => {
  const project = url.searchParams.get('project') ?? '';
  planFor(project);
  const owner = ownerKey();
  if (!owner || url.origin !== process.env.ATLAS_ORIGIN) error(404, 'Not found');
  const location = beginGrant(owner, project, cookies);
  if (!location) error(503, 'Cloudflare connection is not configured');
  redirect(303, location);
};

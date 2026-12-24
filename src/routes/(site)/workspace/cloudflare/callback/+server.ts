import { error, redirect } from '@sveltejs/kit';
import { ownerKey, planFor } from '$lib/server/deployments';
import { completeGrant } from '$lib/server/cloudflareAuth';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, cookies }) => {
  const owner = ownerKey();
  if (!owner || url.origin !== process.env.ATLAS_ORIGIN) error(404, 'Not found');
  const project = await completeGrant(owner, url.searchParams, cookies);
  if (!project) error(400, 'Cloudflare connection failed or expired. Start again from Workspace.');
  planFor(project);
  redirect(303, `/workspace/deployments/${project}`);
};

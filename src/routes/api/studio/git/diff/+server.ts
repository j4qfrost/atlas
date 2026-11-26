import { diagramDiff } from '$lib/server/studioGit';
import { error, json } from '@sveltejs/kit';

export const GET = async ({ url }) => {
  const owner = url.searchParams.get('owner');
  const name = url.searchParams.get('name');
  if (!owner || !name) throw error(400, 'owner and name required');
  return json({ diff: await diagramDiff(owner, name) });
};

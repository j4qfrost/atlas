import { findProject } from '$lib/server/data';
import { repoStatus } from '$lib/server/integrations/forgejo';
import { ciStatus } from '$lib/server/integrations/woodpecker';
import type { LiveStatus } from '$lib/types';
import { error, json } from '@sveltejs/kit';

// Short in-process TTL cache so a page reload doesn't hammer Forgejo/Woodpecker.
const TTL_MS = 60_000;
const cache = new Map<string, { at: number; val: LiveStatus }>();

export const GET = async ({ params }) => {
  const project = findProject(params.name);
  if (!project) throw error(404, `unknown project "${params.name}"`);

  const cached = cache.get(project.name);
  if (cached && Date.now() - cached.at < TTL_MS) return json(cached.val);

  const [repo, ci] = await Promise.all([repoStatus(project.name), ciStatus(project.name)]);
  const val: LiveStatus = { repo, ci };
  cache.set(project.name, { at: Date.now(), val });
  return json(val);
};

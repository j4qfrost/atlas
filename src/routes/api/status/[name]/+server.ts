import { findProject } from '$lib/server/data';
import { ciStatus } from '$lib/server/integrations/actions';
import { repoStatus } from '$lib/server/integrations/forgejo';
import { dataOrNull } from '$lib/server/integrations/types';
import { RateLimiter, enforce } from '$lib/server/rateLimit';
import type { LiveStatus } from '$lib/types';
import { error, json } from '@sveltejs/kit';

// Short in-process TTL cache so a page reload doesn't hammer Forgejo.
const TTL_MS = 60_000;
const cache = new Map<string, { at: number; val: LiveStatus }>();
// a cache miss costs two Forgejo API calls; the cache key space is the (small) project list
const limiter = new RateLimiter(120);

export const GET = async ({ params, request, getClientAddress }) => {
  enforce(limiter, request, getClientAddress);
  const project = findProject(params.name);
  if (!project) throw error(404, `unknown project "${params.name}"`);

  const cached = cache.get(project.name);
  if (cached && Date.now() - cached.at < TTL_MS) return json(cached.val);

  const [repo, ci] = await Promise.all([repoStatus(project.name), ciStatus(project.name)]);
  // The wire format stays nullable: a failed probe renders the same as an offline service.
  const val: LiveStatus = { repo: dataOrNull(repo), ci: dataOrNull(ci) };
  cache.set(project.name, { at: Date.now(), val });
  return json(val);
};

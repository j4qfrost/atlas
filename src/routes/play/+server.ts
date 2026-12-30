import { projectLevel } from '$lib/server/data';
import { playtestUrl } from '$lib/server/integrations/cloudflare';
import { PLAYTEST } from '$lib/server/instance';
import { authEnabled, enabledProviders } from '$lib/server/oauth';
import { error, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

// Resolve on each launch, not from stale layout data or a public client bundle.
export const GET: RequestHandler = ({ locals }) => {
  if (!locals.user && authEnabled() && enabledProviders().some((p) => p.id === 'forgejo')) {
    redirect(302, '/auth/login/forgejo?to=%2Fplay');
  }
  if (projectLevel(PLAYTEST) === 'none') error(404, 'Not found');
  redirect(302, playtestUrl() ?? `/project/${PLAYTEST}`);
};

import { projectLevel } from '$lib/server/data';
import { playtestPlayerUrl } from '$lib/server/integrations/cloudflare';
import { authEnabled, enabledProviders } from '$lib/server/oauth';
import { error, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

// Resolve on each launch, not from stale layout data or a public client bundle.
export const GET: RequestHandler = ({ locals }) => {
  if (!locals.user && authEnabled() && enabledProviders().some((p) => p.id === 'forgejo')) {
    redirect(302, '/auth/login/forgejo?to=%2Fplay');
  }
  if (projectLevel('playtest') === 'none') error(404, 'Not found');
  redirect(302, playtestPlayerUrl() ?? '/project/playtest');
};

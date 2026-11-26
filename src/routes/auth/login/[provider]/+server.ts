import {
  STATE_COOKIE,
  authEnabled,
  authSecret,
  authorizeUrl,
  isProviderId,
  safeReturnTo
} from '$lib/server/oauth';
import { randomToken, seal } from '$lib/server/session';
import { error, redirect } from '@sveltejs/kit';

/** Start sign-in: stash state + PKCE verifier in a short-lived signed cookie, go to the provider. */
export const GET = async ({ params, url, cookies }) => {
  if (!authEnabled() || !isProviderId(params.provider)) throw error(404, 'Not found');
  const state = randomToken();
  const verifier = randomToken(48);
  const to = authorizeUrl(params.provider, url.origin, state, verifier);
  if (!to) throw error(404, `${params.provider} sign-in is not configured`);
  cookies.set(
    STATE_COOKIE,
    seal(
      authSecret() as string,
      'oauth-state',
      {
        state,
        verifier,
        provider: params.provider,
        returnTo: safeReturnTo(url.searchParams.get('to'))
      },
      600
    ),
    {
      path: '/auth',
      httpOnly: true,
      sameSite: 'lax',
      secure: url.protocol === 'https:',
      maxAge: 600
    }
  );
  throw redirect(302, to);
};

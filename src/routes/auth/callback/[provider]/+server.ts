import {
  SESSION_COOKIE,
  SESSION_TTL,
  STATE_COOKIE,
  authEnabled,
  authSecret,
  completeLogin,
  isAllowed,
  isProviderId,
  safeReturnTo,
  type User
} from '$lib/server/oauth';
import { seal, unseal } from '$lib/server/session';
import { error, redirect } from '@sveltejs/kit';
import { timingSafeEqual } from 'node:crypto';

type State = { state: string; verifier: string; provider: string; returnTo: string };

const fail = (reason: string) => redirect(302, `/login?error=${encodeURIComponent(reason)}`);

/** Provider redirect target: verify state, exchange the code, set the session, enforce allowlist. */
export const GET = async ({ params, url, cookies }) => {
  if (!authEnabled() || !isProviderId(params.provider)) throw error(404, 'Not found');
  const secret = authSecret() as string;
  const st = unseal<State>(secret, 'oauth-state', cookies.get(STATE_COOKIE));
  cookies.delete(STATE_COOKIE, { path: '/auth' });

  const got = url.searchParams.get('state') ?? '';
  if (
    !st ||
    st.provider !== params.provider ||
    got.length !== st.state.length ||
    !timingSafeEqual(Buffer.from(got), Buffer.from(st.state))
  )
    throw fail('expired');
  if (url.searchParams.get('error')) throw fail('denied');
  const code = url.searchParams.get('code');
  if (!code) throw fail('denied');

  let user: User;
  try {
    user = await completeLogin(params.provider, url.origin, code, st.verifier);
  } catch (e) {
    console.error(`[auth] ${params.provider} sign-in failed:`, e instanceof Error ? e.message : e);
    throw fail('provider');
  }
  if (!user.id && !user.login) throw fail('provider');

  // Accounts not on the allowlist are not given a session at all — they just see the public site.
  if (!isAllowed(user)) {
    console.warn(`[auth] ${user.provider}:${user.login} (${user.id}) is not on the allowlist`);
    throw fail('not-allowed');
  }
  cookies.set(SESSION_COOKIE, seal(secret, 'session', user, SESSION_TTL), {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: url.protocol === 'https:',
    maxAge: SESSION_TTL
  });
  throw redirect(302, safeReturnTo(st.returnTo));
};

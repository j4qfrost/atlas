import {
  SESSION_COOKIE,
  SESSION_TTL,
  STATE_COOKIE,
  authEnabled,
  authSecret,
  completeLogin,
  isProviderId,
  safeReturnTo,
  type Tokens,
  type User
} from '$lib/server/oauth';
import { seal, unseal } from '$lib/server/session';
import {
  cachedRepoLevels,
  dropCachedAccess,
  fetchRepoLevels,
  TokenRejected
} from '$lib/server/access';
import { userKey, writeTokens } from '$lib/server/viewer';
import { error, redirect } from '@sveltejs/kit';
import { timingSafeEqual } from 'node:crypto';

type State = { state: string; verifier: string; provider: string; returnTo: string };

const fail = (reason: string) => redirect(302, `/login?error=${encodeURIComponent(reason)}`);

/** Provider redirect target: verify state, exchange the code, set the session (+ Forgejo token). */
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
  let tokens: Tokens;
  try {
    ({ user, tokens } = await completeLogin(params.provider, url.origin, code, st.verifier));
  } catch (e) {
    console.error(`[auth] ${params.provider} sign-in failed:`, e instanceof Error ? e.message : e);
    throw fail('provider');
  }
  if (!user.id && !user.login) throw fail('provider');

  // Every account gets a session. What it can see is decided per request from Forgejo (or the
  // ATLAS_AUTH_ALLOW break-glass list); an account with no grants just sees the public portfolio.
  const secure = url.protocol === 'https:';
  const key = userKey(user);
  dropCachedAccess(key);
  if (user.provider === 'forgejo') {
    // Forgejo can reuse an old grant even after Atlas requests additional scopes.
    // Detect rejection before issuing a session that the next request would discard.
    try {
      await cachedRepoLevels(key, () => fetchRepoLevels(tokens.access));
    } catch (e) {
      if (!(e instanceof TokenRejected)) throw e;
      const to = encodeURIComponent(safeReturnTo(st.returnTo));
      throw redirect(302, `/login?error=forgejo-grant&to=${to}`);
    }
    writeTokens(cookies, secret, tokens, secure);
  }
  cookies.set(SESSION_COOKIE, seal(secret, 'session', user, SESSION_TTL), {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure,
    maxAge: SESSION_TTL
  });
  throw redirect(302, safeReturnTo(st.returnTo));
};

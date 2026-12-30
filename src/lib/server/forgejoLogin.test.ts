import { afterEach, expect, it, vi } from 'vitest';
import { GET } from '../../routes/auth/callback/[provider]/+server';
import { dropCachedAccess } from './access';
import { completeLogin, SESSION_COOKIE, STATE_COOKIE, TOKEN_COOKIE } from './oauth';
import { seal } from './session';

const secret = 'x'.repeat(40);
const to = '/project/example-app';

afterEach(() => {
  dropCachedAccess();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function configureProvider() {
  vi.stubEnv('ATLAS_AUTH_SECRET', secret);
  vi.stubEnv('ATLAS_OAUTH_FORGEJO_ID', 'app');
  vi.stubEnv('ATLAS_OAUTH_FORGEJO_SECRET', 'test');
  vi.stubEnv('ATLAS_OAUTH_FORGEJO_URL', 'https://git.example');
  vi.stubEnv('ATLAS_OAUTH_FORGEJO_INTERNAL_URL', 'http://forgejo:3000');
}

it.each([
  ['invalid client secret', 'client-secret'],
  ['invalid empty client secret', 'client-secret'],
  ['unexpected redirect URI', 'redirect-uri'],
  ['redirect_uri does not match the authorization request', 'redirect-uri'],
  ['client is not authorized', 'authorization-code'],
  ['failed PKCE code challenge', 'pkce'],
  ['sensitive provider text', 'unspecified']
])(
  'classifies Forgejo token failures without logging provider text: %s',
  async (description, reason) => {
    configureProvider();
    vi.stubGlobal('fetch', async () =>
      Response.json(
        { error: 'unauthorized_client', error_description: description },
        { status: 400 }
      )
    );
    await expect(
      completeLogin('forgejo', 'https://atlas.example', 'code', 'verifier')
    ).rejects.toMatchObject({ message: `token request failed: unauthorized_client (${reason})` });
  }
);

it('does not echo arbitrary OAuth error fields', async () => {
  configureProvider();
  vi.stubGlobal('fetch', async () => Response.json({ error: 'secret value' }, { status: 400 }));
  await expect(
    completeLogin('forgejo', 'https://atlas.example', 'code', 'verifier')
  ).rejects.toMatchObject({ message: 'token request failed: HTTP 400' });
});

async function callback(status: number, location: string) {
  configureProvider();
  const state = { state: 'ok', verifier: 'verifier', provider: 'forgejo', returnTo: to };
  const cookies = {
    get: (key: string) =>
      key === STATE_COOKIE ? seal(secret, 'oauth-state', state, 60) : undefined,
    delete: vi.fn(),
    set: vi.fn()
  };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ access_token: 'synthetic' }))
    .mockResolvedValueOnce(Response.json({ sub: '42', preferred_username: 'test' }))
    .mockResolvedValueOnce(Response.json([], { status }));
  vi.stubGlobal('fetch', fetch);
  await expect(
    GET({
      params: { provider: 'forgejo' },
      url: new URL('https://atlas.example/auth/callback/forgejo?state=ok&code=test'),
      cookies
    } as unknown as Parameters<typeof GET>[0])
  ).rejects.toMatchObject({ status: 302, location });
  expect(fetch).toHaveBeenCalledWith(
    'http://forgejo:3000/api/v1/user/repos?limit=50&page=1',
    expect.objectContaining({
      headers: expect.objectContaining({ authorization: 'Bearer synthetic' })
    })
  );
  return cookies.set.mock.calls.map(([name]) => name);
}

it('explains rejected Forgejo grants before issuing cookies and keeps the original destination', async () => {
  expect(await callback(403, '/login?error=forgejo-grant&to=%2Fproject%2Fexample-app')).toEqual([]);
});

it('allows sign-in with a valid but empty repository list', async () => {
  expect(await callback(200, to)).toEqual([TOKEN_COOKIE, SESSION_COOKIE]);
});

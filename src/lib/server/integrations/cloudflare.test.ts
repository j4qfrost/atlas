import type { Cookies } from '@sveltejs/kit';
import { afterEach, expect, it, vi } from 'vitest';
import { beginGrant, cloudCredential, completeGrant, forgetGrant } from '../cloudflareAuth';
import { inspectCloudflare, targetFor } from './cloudflare';

const db = { id: '11111111-2222-3333-4444-555555555555', name: 'test' };
const app = {
  worker: 'game',
  host: 'play.example.org',
  application: db.id,
  audience: 'a'.repeat(64)
};
const target = { account: 'b'.repeat(32), d1: db, services: [app] };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('never accepts arbitrary URLs or a shared app boundary', () => {
  const parse = (t: unknown) => targetFor('game', JSON.stringify({ game: t }));
  expect(parse(target)).toEqual(target);
  expect(parse({ ...target, account: 'https://example.org' })).toBeNull();
  expect(parse({ ...target, services: [app, app] })).toBeNull();
  expect(targetFor('game', '{bad')).toBeNull();
});

it('checks only expected metadata using GET, with no raw responses in results', async () => {
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    expect(url.startsWith('https://api.cloudflare.com/client/v4/accounts/')).toBe(true);
    expect(init.method).toBe('GET');
    expect(init.redirect).toBe('error');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer test-token');
    const result = url.includes('/d1/')
      ? { uuid: db.id, name: 'test' }
      : url.includes('/access/')
        ? { domain: app.host, type: 'self_hosted', aud: app.audience }
        : [{ hostname: app.host, service: 'game', enabled: true }];
    return Response.json({ success: true, result, internal: 'sensitive' });
  });
  vi.stubGlobal('fetch', fetcher);
  const results = await inspectCloudflare(target, 'test-token');
  expect(results.map((r) => r.status)).toEqual(['match', 'match', 'match']);
  expect(JSON.stringify(results)).not.toMatch(/sensitive|test-token|example.org/);
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(new Response('secret', { status: 403 }))
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(Response.json({ success: true, result: [] }))
  );
  expect((await inspectCloudflare(target, 'x')).map((r) => r.status)).toEqual([
    'unknown',
    'unknown',
    'mismatch'
  ]);
});

it('checks provisioning handoff bindings without exposing policy or identity data', async () => {
  const provider = '00000000-0000-4000-8000-000000000001';
  const policy = '00000000-0000-4000-8000-000000000002';
  const config = { ...target, provider, services: [{ ...app, policy }] };
  const parse = (value: unknown) => targetFor('playtest', JSON.stringify({ playtest: value }));
  expect(parse(config)).toEqual(config);
  expect(parse({ ...target, provider })).toBeNull();
  expect(parse({ ...config, provider: undefined })).toBeNull();
  const access = {
    domain: app.host,
    aud: app.audience,
    type: 'self_hosted',
    allowed_idps: [provider],
    policies: [{ id: policy }],
    destinations: [{ type: 'public', uri: app.host }]
  };
  const inspect = async (overrides: object) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ success: true, result: { ...access, ...overrides } }))
    );
    return (await inspectCloudflare(config, 'fixture'))[1];
  };
  expect((await inspect({})).status).toBe('match');
  for (const overrides of [
    { policies: [] },
    { allowed_idps: [provider, policy] },
    { destinations: [{ ...access.destinations[0], overrides: [{}] }] },
    { allow_authenticate_via_warp: true }
  ]) {
    const finding = await inspect(overrides);
    expect(finding.status).toBe('mismatch');
    expect(JSON.stringify(finding)).not.toContain(provider);
  }
});

it('binds one-use OAuth state and the resulting grant to the Atlas identity', async () => {
  vi.stubEnv('ATLAS_CF_READ_TOKEN', '');
  vi.stubEnv('ATLAS_CF_CLIENT_ID', 'test-id');
  vi.stubEnv('ATLAS_CF_CLIENT_SECRET', 'secret');
  vi.stubEnv('ATLAS_ORIGIN', 'https://atlas.example.org');
  vi.stubEnv('ATLAS_CF_SCOPES', 'workers-platform.read');
  const jar = new Map<string, string>();
  const cookies = {
    get: jar.get.bind(jar),
    set: jar.set.bind(jar),
    delete: jar.delete.bind(jar)
  } as unknown as Cookies;
  const fetcher = vi.fn(async () =>
    Response.json({ access_token: 'private-token', expires_in: 600 })
  );
  vi.stubGlobal('fetch', fetcher);
  const location = new URL(beginGrant('owner', 'game', cookies) as string);
  expect(location.searchParams.get('code_challenge_method')).toBe('S256');
  expect(location.origin).toBe('https://dash.cloudflare.com');
  const query = new URLSearchParams({
    state: location.searchParams.get('state') as string,
    code: 'code'
  });
  expect(
    await completeGrant('owner', new URLSearchParams('state=bad&code=code'), cookies)
  ).toBeNull();
  expect(await completeGrant('owner', query, cookies)).toBe('game');
  expect(await completeGrant('owner', query, cookies)).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect([...jar.values()]).not.toContain('private-token');
  expect(cloudCredential('owner', cookies)?.token).toBe('private-token');
  expect(cloudCredential('someone-else', cookies)).toBeNull();
  forgetGrant(cookies);
  expect(cloudCredential('owner', cookies)).toBeNull();
  vi.stubEnv('ATLAS_CF_READ_TOKEN', 'server-token');
  expect(cloudCredential(undefined, cookies)).toBeNull();
  vi.stubEnv('ATLAS_CF_SCOPES', 'workers-platform.write');
  expect(beginGrant('owner', 'game', cookies)).toBeNull();
});

// @vitest-environment node
import type { Cookies } from '@sveltejs/kit';
import { afterEach, expect, it, vi } from 'vitest';
import { load } from '../../routes/(site)/project/[name]/+page.server';
import { GET as play } from '../../routes/play/+server';
import { Access, dropCachedAccess } from './access';
import { findProject, projectLevel, publicProjects } from './data';
import { playtestUrl } from './integrations/cloudflare';
import { PLAYTEST } from './instance';
import { SESSION_COOKIE, TOKEN_COOKIE } from './oauth';
import { requestContext } from './requestView';
import { encrypt, seal } from './session';
import { resolveViewer } from './viewer';

const grants = new Map([[`j4qfrost/${PLAYTEST}`, 'read' as const]]);
const reader = new Access('none', grants, true);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  dropCachedAccess();
});

it('requires a Forgejo identity AND a real repository grant even for internal viewers', () => {
  const cases: [Access, string?][] = [
    [Access.anonymous()],
    [Access.siteAdmin(false)],
    [Access.siteAdmin(), 'forgejo:1'],
    [reader, 'github:1'],
    [reader, 'discord:1'],
    [new Access('none', new Map([['j4qfrost/atlas-data', 'admin']]), true), 'forgejo:1'],
    [new Access('none', grants, false), 'forgejo:1']
  ];
  for (const [access, userKey] of cases) {
    requestContext.run({ view: 'internal', access, userKey }, () => {
      expect(findProject(PLAYTEST)).toBeUndefined();
      expect(projectLevel(PLAYTEST)).toBe('none');
    });
  }
  expect(publicProjects().some((p) => p.name === PLAYTEST)).toBe(false);
});

it('a Forgejo reader sees the private repo without gaining deployment rights', () => {
  requestContext.run({ view: 'public', access: reader, userKey: 'forgejo:1' }, () => {
    expect(findProject(PLAYTEST)?.repo.forgejo).toBe(
      `https://git.legionofweird.dev/j4qfrost/${PLAYTEST}`
    );
    expect(projectLevel(PLAYTEST)).toBe('read');
    expect(reader.owner).toBe(false);
  });
});

it('serves only a placeholder to the reader and returns 404 on direct anonymous access', async () => {
  const page = (access: Access, userKey?: string) =>
    requestContext.run({ view: 'public', access, userKey }, async () =>
      load({ params: { name: PLAYTEST }, locals: { access } } as Parameters<typeof load>[0])
    );
  await expect(page(Access.anonymous())).rejects.toMatchObject({ status: 404 });
  await expect(page(Access.siteAdmin(), 'github:1')).rejects.toMatchObject({ status: 404 });
  const result = await page(reader, 'forgejo:1');
  expect(result).toMatchObject({ deploymentBoard: false });
  expect(result?.playtest).toEqual({
    platform: 'Browser · WebGL2',
    url: null
  });
});

function launch(access: Access, userKey?: string) {
  return () =>
    requestContext.run({ view: 'public', access, userKey }, () =>
      play({ locals: { user: userKey ? { provider: userKey.split(':')[0] } : null } } as Parameters<
        typeof play
      >[0])
    );
}

it('returns to the shortcut after login and never discloses a private destination without a grant', () => {
  vi.stubEnv('ATLAS_AUTH_SECRET', 'x'.repeat(40));
  vi.stubEnv('ATLAS_OAUTH_FORGEJO_URL', 'https://git.example');
  vi.stubEnv('ATLAS_OAUTH_FORGEJO_ID', 'app');
  vi.stubEnv('ATLAS_OAUTH_FORGEJO_SECRET', 'test');
  vi.stubEnv('ATLAS_CF_TARGETS', '{}');
  expect(launch(Access.anonymous())).toThrow(
    expect.objectContaining({ location: '/auth/login/forgejo?to=%2Fplay' })
  );
  expect(launch(Access.siteAdmin(), 'forgejo:1')).toThrow(expect.objectContaining({ status: 404 }));
  expect(launch(reader, 'github:1')).toThrow(expect.objectContaining({ status: 404 }));
  expect(launch(reader, 'forgejo:1')).toThrow(
    expect.objectContaining({ location: `/project/${PLAYTEST}` })
  );
});

it('requires an explicit host match, both Access applications and the named Player', () => {
  const service = (role: string, digit: string) => ({
    worker: `${PLAYTEST}-${role}`,
    host: `${role}.example.org`,
    audience: digit.repeat(64),
    application: `00000000-0000-4000-8000-00000000000${digit}`
  });
  const player = service('player', '1');
  const arbiter = service('arbiter', '2');
  function url(confirmedPlayerHost?: string, services = [arbiter, player]) {
    vi.stubEnv(
      'ATLAS_CF_TARGETS',
      JSON.stringify({
        [PLAYTEST]: {
          account: 'a'.repeat(32),
          d1: { id: '00000000-0000-4000-8000-000000000003', name: PLAYTEST },
          services,
          confirmedPlayerHost
        }
      })
    );
    return playtestUrl();
  }
  expect(url()).toBeNull();
  expect(url(arbiter.host)).toBeNull();
  expect(url(player.host, [player])).toBeNull();
  expect(url(player.host, [player, { ...arbiter, audience: player.audience }])).toBeNull();
  expect(url(player.host)).toBe('https://player.example.org/');
  expect(launch(reader, 'forgejo:1')).toThrow(
    expect.objectContaining({ location: 'https://player.example.org/' })
  );
  expect(launch(Access.siteAdmin(), 'forgejo:1')).toThrow(expect.objectContaining({ status: 404 }));
});

it('resolves actual grants for an allowlisted Forgejo login', async () => {
  const secret = 's'.repeat(40);
  vi.stubEnv('ATLAS_AUTH_SECRET', secret);
  vi.stubEnv('ATLAS_AUTH_ALLOW', 'forgejo:owner');
  vi.stubEnv('ATLAS_OAUTH_FORGEJO_URL', 'https://forgejo.test');
  const user = { provider: 'forgejo', id: '4', login: 'owner' };
  const values = new Map([
    [SESSION_COOKIE, seal(secret, 'session', user, 60)],
    [TOKEN_COOKIE, encrypt(secret, 'forgejo-token', JSON.stringify({ access: 'fixture' }))]
  ]);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json([{ full_name: `j4qfrost/${PLAYTEST}`, permissions: { pull: true } }])
    )
  );
  const { access } = await resolveViewer(
    { get: (name: string) => values.get(name) } as Cookies,
    true
  );
  expect(access.isSiteAdmin).toBe(true);
  expect(access.repos.get(`j4qfrost/${PLAYTEST}`)).toBe('read');
});

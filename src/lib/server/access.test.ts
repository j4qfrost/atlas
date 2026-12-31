// @vitest-environment node
import projects from '$data/projects.json';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Access,
  TokenRejected,
  atLeast,
  cachedGrants,
  dropCachedAccess,
  fetchRepoLevels,
  fetchRestricted,
  levelOf,
  repoSlug,
  type Grants,
  type Level
} from './access';
import { currentAccess, findProject, loadProjects, projectLevel, requireOwner } from './data';
import { PLAYTEST } from './instance';
import { requestContext } from './requestView';
import { decrypt, encrypt } from './session';
import { accountSlug, branchFor } from './studioRoot';

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
  dropCachedAccess();
  vi.restoreAllMocks();
});

const grants = (entries: [string, Level][]) => new Access('none', new Map(entries), true);
const as = <T>(access: Access, fn: () => T): T =>
  requestContext.run({ view: access.isSiteAdmin ? 'internal' : 'public', access }, fn);

describe('levels', () => {
  it("maps Forgejo's permission flags", () => {
    expect(levelOf({ admin: true, push: true, pull: true })).toBe('admin');
    expect(levelOf({ push: true, pull: true })).toBe('write');
    expect(levelOf({ pull: true })).toBe('read');
    expect(levelOf({})).toBe('none');
    expect(levelOf(undefined)).toBe('none');
    expect(atLeast('write', 'read')).toBe(true);
    expect(atLeast('read', 'write')).toBe(false);
  });

  it('parses owner/repo from a Forgejo URL', () => {
    expect(repoSlug('https://git.example/J4qfrost/Moot')).toBe('j4qfrost/moot');
    expect(repoSlug('https://git.example/org/repo.git')).toBe('org/repo');
    expect(repoSlug('https://git.example/sub/path/org/repo')).toBe('org/repo');
    expect(repoSlug('https://git.example/only')).toBeNull();
    expect(repoSlug('not a url')).toBeNull();
    expect(repoSlug(null)).toBeNull();
  });
});

describe('Access', () => {
  const pub = {
    visibility: 'public' as const,
    repo: { forgejo: 'https://g/j4qfrost/pub', github: null }
  };
  const priv = {
    visibility: 'internal' as const,
    repo: { forgejo: 'https://g/j4qfrost/priv', github: null }
  };

  it('anonymous: public projects are read-only, everything else hidden', () => {
    const a = Access.anonymous();
    expect(a.project(pub)).toBe('read');
    expect(a.project(priv)).toBe('none');
    expect(a.namespace()).toBe('none');
    expect(a.owner).toBe(false);
    expect(a.anyWrite).toBe(false);
    expect(a.beyondPublic).toBe(false);
  });

  it('a collaborator / team grant opens exactly that repo', () => {
    const a = grants([['j4qfrost/priv', 'write']]);
    expect(a.project(priv)).toBe('write');
    expect(a.project(pub)).toBe('read'); // public floor
    expect(a.namespace()).toBe('none');
    expect(a.anyWrite).toBe(true);
    expect(a.beyondPublic).toBe(true);
    expect(a.owner).toBe(false);
  });

  it('a read grant on a public repo never lowers it, write raises it', () => {
    expect(grants([['j4qfrost/pub', 'write']]).project(pub)).toBe('write');
  });

  it('owner = admin on the namespace repo (configurable)', () => {
    expect(grants([['j4qfrost/atlas-data', 'admin']]).owner).toBe(true);
    expect(grants([['j4qfrost/atlas-data', 'write']]).owner).toBe(false);
    expect(grants([['j4qfrost/atlas-data', 'write']]).namespace()).toBe('write');
    process.env.ATLAS_NAMESPACE_REPO = 'Team/Portfolio';
    expect(grants([['team/portfolio', 'admin']]).owner).toBe(true);
    expect(grants([['j4qfrost/atlas-data', 'admin']]).owner).toBe(false);
  });

  it('site admin sees and edits everything', () => {
    const a = Access.siteAdmin();
    expect(a.project(priv)).toBe('admin');
    expect(a.owner).toBe(true);
  });
});

describe('fetchRepoLevels', () => {
  const page = (n: number, from = 0) =>
    Array.from({ length: n }, (_, i) => ({
      full_name: `Org/r${from + i}`,
      permissions: { pull: true, push: i % 2 === 0 }
    }));

  it('pages through /user/repos with the bearer token', async () => {
    process.env.ATLAS_OAUTH_FORGEJO_INTERNAL_URL = 'http://forgejo:3000/';
    const f = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(page(50))))
      .mockResolvedValueOnce(new Response(JSON.stringify(page(3, 50))));
    const m = await fetchRepoLevels('tok', f as unknown as typeof fetch);
    expect(m.size).toBe(53);
    expect(m.get('org/r0')).toBe('write');
    expect(m.get('org/r1')).toBe('read');
    expect(f).toHaveBeenCalledTimes(2);
    const [url, init] = f.mock.calls[1];
    expect(url).toBe('http://forgejo:3000/api/v1/user/repos?limit=50&page=2');
    expect(init.headers.authorization).toBe('Bearer tok');
  });

  it('a 401 is a token rejection, a 500 is an outage', async () => {
    const r401 = vi.fn().mockResolvedValue(new Response('', { status: 401 }));
    await expect(fetchRepoLevels('t', r401 as unknown as typeof fetch)).rejects.toBeInstanceOf(
      TokenRejected
    );
    const r500 = vi.fn().mockResolvedValue(new Response('', { status: 500 }));
    await expect(fetchRepoLevels('t', r500 as unknown as typeof fetch)).rejects.not.toBeInstanceOf(
      TokenRejected
    );
  });
});

describe('fetchRestricted', () => {
  it('trusts only an explicit false', async () => {
    const ask = (body: unknown, status = 200) =>
      fetchRestricted('t', (async () => Response.json(body, { status })) as typeof fetch);
    expect(await ask({ restricted: false })).toBe(false);
    expect(await ask({ restricted: true })).toBe(true);
    expect(await ask({})).toBe(true);
    await expect(ask({}, 401)).rejects.toBeInstanceOf(TokenRejected);
  });
});

describe('cachedGrants', () => {
  const m = (l: Level): Grants => ({ levels: new Map([['o/r', l]]), restricted: false });
  const none: Grants = { levels: new Map(), restricted: false };

  it('caches for the TTL and dedupes concurrent misses', async () => {
    const load = vi.fn().mockResolvedValue(m('read'));
    const [a, b] = await Promise.all([cachedGrants('u', load), cachedGrants('u', load)]);
    expect(a).toBe(b);
    await cachedGrants('u', load);
    expect(load).toHaveBeenCalledTimes(1);
    // past the TTL Forgejo is asked again — a revoked grant disappears
    load.mockResolvedValue(none);
    const later = await cachedGrants('u', load, Date.now() + 61_000);
    expect(later.levels.size).toBe(0);
  });

  it('serves the last good grants through a short outage, never through a rejection', async () => {
    await cachedGrants('u', async () => m('write'));
    const down = await cachedGrants(
      'u',
      async () => {
        throw new Error('ECONNREFUSED');
      },
      Date.now() + 61_000
    );
    expect(down.levels.get('o/r')).toBe('write');
    await expect(
      cachedGrants(
        'u',
        async () => {
          throw new TokenRejected('401');
        },
        Date.now() + 61_000 + 16_000 // past the post-failure backoff
      )
    ).rejects.toBeInstanceOf(TokenRejected);
    // and the rejection cleared the cache
    const after = await cachedGrants('u', async () => {
      throw new Error('down');
    });
    expect(after.levels.size).toBe(0);
    expect(after.restricted).toBe(true);
  });

  it('backs off after a failure instead of re-asking Forgejo on every request', async () => {
    const t0 = Date.now();
    const load = vi.fn().mockRejectedValue(new Error('down'));
    await cachedGrants('v', load, t0);
    await cachedGrants('v', load, t0 + 5_000);
    expect(load).toHaveBeenCalledTimes(1);
    await cachedGrants('v', load, t0 + 16_000);
    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe('encrypted token cookie', () => {
  const S = 'k'.repeat(40);
  it('round-trips and rejects tampering / wrong key / wrong purpose', () => {
    const t = encrypt(S, 'forgejo-token', '{"access":"abc"}');
    expect(t).not.toContain('abc');
    expect(decrypt(S, 'forgejo-token', t)).toBe('{"access":"abc"}');
    expect(decrypt('j'.repeat(40), 'forgejo-token', t)).toBeNull();
    expect(decrypt(S, 'other', t)).toBeNull();
    const flipped = Buffer.from(t, 'base64url');
    flipped[flipped.length - 1] ^= 1;
    expect(decrypt(S, 'forgejo-token', flipped.toString('base64url'))).toBeNull();
    expect(decrypt(S, 'forgejo-token', undefined)).toBeNull();
  });
});

describe('project filtering by grant', () => {
  // two private projects from whichever dataset is loaded (sample or real)
  const [mine, other] = projects
    .filter((p) => p.visibility === 'internal' && p.name !== PLAYTEST)
    .map((p) => p.name);

  it('anonymous sees only public projects, with no private names leaking', () => {
    as(Access.anonymous(), () => {
      const ps = loadProjects();
      expect(ps.length).toBeGreaterThan(0);
      expect(ps.every((p) => p.visibility === 'public')).toBe(true);
      const names = new Set(ps.map((p) => p.name));
      for (const p of ps) {
        expect(p.neighbors.every((n) => names.has(n.name))).toBe(true);
        expect(p.related.every((r) => names.has(r))).toBe(true);
        expect(p.notes).toBeUndefined();
      }
      expect(findProject(mine)).toBeUndefined();
      expect(() => requireOwner()).toThrow();
    });
  });

  it('a collaborator on one private repo sees it (and only it) beyond the public set', () => {
    as(grants([[`j4qfrost/${mine}`, 'read']]), () => {
      const names = new Set(loadProjects().map((p) => p.name));
      expect(names.has(mine)).toBe(true);
      expect(names.has('moot')).toBe(true); // public
      expect(names.has(other)).toBe(false);
      expect(projectLevel(mine)).toBe('read');
      expect(projectLevel(other)).toBe('none');
      for (const p of loadProjects())
        expect(p.neighbors.every((n) => names.has(n.name))).toBe(true);
      expect(() => requireOwner()).toThrow();
    });
  });

  it('admin on the namespace repo is the owner: everything, unscrubbed', () => {
    as(grants([['j4qfrost/atlas-data', 'admin']]), () => {
      expect(currentAccess().owner).toBe(true);
      expect(() => requireOwner()).not.toThrow();
      expect(loadProjects().some((p) => p.visibility === 'internal')).toBe(true);
    });
  });
});

describe('studio checkouts', () => {
  it('derives a safe, collision-free worktree slug and branch per account', () => {
    expect(accountSlug('forgejo:42', 'Alice.Smith')).toBe('alice-smith-42');
    expect(accountSlug('github:7', 'alice')).toBe('github-alice-7');
    expect(accountSlug('forgejo:1', '../../etc')).toBe('etc-1');
    expect(branchFor('Alice.Smith')).toBe('studio-alice.smith');
    expect(branchFor('..')).toBe('studio-user');
  });
});

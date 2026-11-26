import { describe, expect, it } from 'vitest';
import { publicLeaks } from '../../scripts/diagrams.mjs';
import { apiUrl, probeGit, resolveReadable } from '../../scripts/public-check.mjs';

// Fake anonymous API: url → status/body, so the remote-truth logic is tested without network.
function fakeFetch(table: Record<string, { status: number; body?: unknown } | 'throw'>) {
  return async (url: string) => {
    const r = table[url];
    if (!r || r === 'throw') throw new Error('network');
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status });
  };
}

const rec = (name: string, github: string | null, forgejo: string | null) => ({
  name,
  visibility: 'internal',
  repo: { github, forgejo }
});
const GH = (n: string) => `https://api.github.com/repos/j4qfrost/${n}`;
const FJ = (n: string) => `https://git.legionofweird.dev/api/v1/repos/j4qfrost/${n}`;

describe('public visibility from remotes', () => {
  it('maps web URLs to anonymous API URLs', () => {
    expect(apiUrl('https://github.com/j4qfrost/lavender')).toBe(GH('lavender'));
    expect(apiUrl('https://git.legionofweird.dev/j4qfrost/moot.git')).toBe(FJ('moot'));
    expect(apiUrl('not a url')).toBeNull();
  });

  it('readable when ANY remote is public; private when all 404; no remote = private', async () => {
    const fetchImpl = fakeFetch({
      [GH('lavender')]: { status: 200, body: { private: false } },
      [FJ('moot')]: { status: 200, body: { private: false } },
      [GH('comfrey')]: { status: 404 },
      [FJ('comfrey')]: { status: 404 },
      [FJ('tsuzuki')]: { status: 404 }
    });
    const { readable, unknown } = await resolveReadable(
      [
        rec(
          'lavender',
          'https://github.com/j4qfrost/lavender',
          'https://git.legionofweird.dev/j4qfrost/lavender'
        ),
        rec('moot', null, 'https://git.legionofweird.dev/j4qfrost/moot'),
        rec(
          'comfrey',
          'https://github.com/j4qfrost/comfrey',
          'https://git.legionofweird.dev/j4qfrost/comfrey'
        ),
        rec('tsuzuki', null, 'https://git.legionofweird.dev/j4qfrost/tsuzuki'),
        rec('nowhere', null, null)
      ],
      fetchImpl as typeof fetch
    );
    expect(readable).toEqual({
      lavender: true,
      moot: true,
      comfrey: false,
      tsuzuki: false,
      nowhere: false
    });
    expect(unknown).toEqual([]);
  });

  it('an authenticated-looking private:true body is private; unreachable is UNKNOWN, never public', async () => {
    const fetchImpl = fakeFetch({
      [FJ('a')]: { status: 200, body: { private: true } },
      [FJ('b')]: 'throw',
      [GH('c')]: { status: 403 } // rate limited
    });
    const { readable, unknown } = await resolveReadable(
      [
        rec('a', null, 'https://git.legionofweird.dev/j4qfrost/a'),
        rec('b', null, 'https://git.legionofweird.dev/j4qfrost/b'),
        rec('c', 'https://github.com/j4qfrost/c', null)
      ],
      fetchImpl as typeof fetch,
      () => 'unknown' // git fallback can't answer either
    );
    expect(readable).toEqual({ a: false });
    expect(unknown.map((u) => u.name).sort()).toEqual(['b', 'c']);
  });
});

describe('git fallback when the API is rate-limited', () => {
  it('a rate-limited API defers to the anonymous git probe', async () => {
    const { readable, unknown } = await resolveReadable(
      [
        rec('c', 'https://github.com/j4qfrost/c', null),
        rec('d', 'https://github.com/j4qfrost/d', null)
      ],
      fakeFetch({ [GH('c')]: { status: 403 }, [GH('d')]: { status: 403 } }) as typeof fetch,
      (url) => (url === GH('c') ? 'public' : 'private')
    );
    expect(readable).toEqual({ c: true, d: false });
    expect(unknown).toEqual([]);
  });
  it('probeGit ignores URLs it does not understand', () => {
    expect(probeGit('https://example.com/whatever')).toBe('unknown');
  });
});

describe('public diagram leak gate', () => {
  const vis = new Map([
    ['lavender', 'public'],
    ['marjoram', 'internal']
  ]);
  it('ignores ordinary comments but checks the displayed # title / # caption', () => {
    expect(publicLeaks('lavender', '# @src marjoram:README.md\na: b\n', vis)).toEqual([]);
    expect(publicLeaks('lavender', '# caption: streams OSC to marjoram.\na: b\n', vis)).toHaveLength(1);
    expect(publicLeaks('lavender', '# title: marjoram bridge\n', vis)).toHaveLength(1);
  });
});

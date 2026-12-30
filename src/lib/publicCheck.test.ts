import { describe, expect, it } from 'vitest';
import { publicLeaks } from '../../scripts/diagrams.mjs';
import { probe, repoBase, resolveReadable } from '../../scripts/public-check.mjs';

// Fake anonymous git smart-HTTP: url → status/content-type, so the remote-truth logic is tested
// without network (and without spawning anything — there is nothing to spawn).
const ADV = 'application/x-git-upload-pack-advertisement';
function fakeFetch(table: Record<string, { status: number; type?: string } | 'throw'>) {
  return async (url: string) => {
    const r = table[url];
    if (!r || r === 'throw') throw new Error('network');
    return new Response('x', {
      status: r.status,
      headers: { 'content-type': r.type ?? 'text/plain' }
    });
  };
}
const refs = (base: string) => `${base}.git/info/refs?service=git-upload-pack`;
const GH = (n: string) => `https://github.com/j4qfrost/${n}`;
const FJ = (n: string) => `https://git.legionofweird.dev/j4qfrost/${n}`;
const rec = (name: string, github: string | null, forgejo: string | null) => ({
  name,
  repo: { github, forgejo }
});

describe('public visibility from remotes (anonymous git smart-HTTP)', () => {
  it('normalizes repo web URLs; refuses non-https', () => {
    expect(repoBase('https://github.com/j4qfrost/lavender')).toBe(GH('lavender'));
    expect(repoBase('https://git.legionofweird.dev/j4qfrost/moot.git')).toBe(FJ('moot'));
    expect(repoBase('http://example.com/a/b')).toBeNull();
    expect(repoBase('not a url')).toBeNull();
  });

  it('public only on 200 + the upload-pack advertisement content type', async () => {
    const f = fakeFetch({
      [refs(GH('a'))]: { status: 200, type: ADV },
      [refs(GH('b'))]: { status: 200, type: 'text/html' }, // e.g. a challenge/login page
      [refs(GH('c'))]: { status: 401 },
      [refs(GH('d'))]: { status: 404 },
      [refs(GH('e'))]: { status: 503 }
    }) as typeof fetch;
    expect(await probe(GH('a'), f)).toBe('public');
    expect(await probe(GH('b'), f)).toBe('unknown');
    expect(await probe(GH('c'), f)).toBe('private');
    expect(await probe(GH('d'), f)).toBe('private');
    expect(await probe(GH('e'), f)).toBe('unknown');
    expect(await probe(GH('zzz'), f)).toBe('unknown'); // network error
  });

  it('Forgejo alone decides: a public GitHub mirror never makes a private project public', async () => {
    const f = fakeFetch({
      [refs(GH('lavender'))]: { status: 200, type: ADV },
      [refs(FJ('lavender'))]: { status: 401 },
      [refs(FJ('moot'))]: { status: 200, type: ADV },
      [refs(GH('flaky'))]: { status: 200, type: ADV },
      [refs(GH('comfrey'))]: { status: 401 },
      [refs(FJ('comfrey'))]: { status: 401 },
      [refs(FJ('tsuzuki'))]: { status: 401 },
      [refs(FJ('flaky'))]: { status: 502 }
    }) as typeof fetch;
    const { readable, unknown } = await resolveReadable(
      [
        rec('lavender', GH('lavender'), FJ('lavender')),
        rec('moot', null, FJ('moot')),
        rec('comfrey', GH('comfrey'), FJ('comfrey')),
        rec('tsuzuki', null, FJ('tsuzuki')),
        rec('nowhere', GH('lavender'), null),
        rec('flaky', GH('flaky'), FJ('flaky'))
      ],
      f
    );
    expect(readable).toEqual({
      lavender: false,
      moot: true,
      comfrey: false,
      tsuzuki: false,
      nowhere: false
    });
    expect(unknown).toEqual([{ name: 'flaky', urls: [FJ('flaky')] }]);
  });
});

describe('public diagram leak gate', () => {
  const vis = new Map([
    ['lavender', 'public'],
    ['marjoram', 'internal']
  ]);
  it('ignores ordinary comments but checks the displayed # title / # caption', () => {
    expect(publicLeaks('lavender', '# @src marjoram:README.md\na: b\n', vis)).toEqual([]);
    expect(
      publicLeaks('lavender', '# caption: streams OSC to marjoram.\na: b\n', vis)
    ).toHaveLength(1);
    expect(publicLeaks('lavender', '# title: marjoram bridge\n', vis)).toHaveLength(1);
  });
});

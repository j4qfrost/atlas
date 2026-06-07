import { afterEach, describe, expect, it, vi } from 'vitest';
import { embedQuery } from './ollama.js';

afterEach(() => vi.unstubAllGlobals());

describe('embedQuery (graceful degradation)', () => {
  it('returns null when fetch rejects (service offline)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));
    expect(await embedQuery('anything')).toBeNull();
  });

  it('returns null on a non-ok response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500 }));
    expect(await embedQuery('anything')).toBeNull();
  });

  it('returns null when the body has no embedding', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }));
    expect(await embedQuery('anything')).toBeNull();
  });

  it('returns the vector on success', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ embedding: [0.1, 0.2, 0.3] }) })
    );
    expect(await embedQuery('anything')).toEqual([0.1, 0.2, 0.3]);
  });
});

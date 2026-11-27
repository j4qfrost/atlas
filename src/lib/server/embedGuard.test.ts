import { describe, expect, it } from 'vitest';
import { MAX_QUERY, makeEmbedGuard, normalizeQuery } from './embedGuard';
import type { IntegrationResult } from './integrations/types';

describe('normalizeQuery', () => {
  it('collapses whitespace and caps the length', () => {
    expect(normalizeQuery('  a \n\t b  ')).toBe('a b');
    expect(normalizeQuery('x'.repeat(5000))).toHaveLength(MAX_QUERY);
  });
});

describe('makeEmbedGuard', () => {
  it('serves repeat queries from the cache (one upstream call)', async () => {
    let calls = 0;
    const g = makeEmbedGuard(async () => {
      calls++;
      return { ok: true, data: [1, 2] };
    });
    await g('Agents');
    const r = await g('  agents ');
    expect(r).toEqual({ ok: true, data: [1, 2] });
    expect(calls).toBe(1);
  });

  it('refuses past the concurrency cap instead of queueing on the embedder', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const g = makeEmbedGuard(
      async (): Promise<IntegrationResult<number[]>> => {
        await gate;
        return { ok: true, data: [1] };
      },
      { maxInflight: 1 }
    );
    const first = g('a');
    const second = await g('b');
    expect(second.ok).toBe(false);
    release();
    expect((await first).ok).toBe(true);
  });

  it('does not cache failures', async () => {
    let calls = 0;
    const g = makeEmbedGuard(async () => {
      calls++;
      return { ok: false, reason: 'unreachable', offline: true };
    });
    await g('q');
    await g('q');
    expect(calls).toBe(2);
  });

  it('keeps the cache bounded', async () => {
    let calls = 0;
    const g = makeEmbedGuard(
      async () => {
        calls++;
        return { ok: true, data: [0] };
      },
      { cacheSize: 2 }
    );
    await g('a');
    await g('b');
    await g('c'); // evicts a
    await g('a');
    expect(calls).toBe(4);
  });
});

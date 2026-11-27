import { describe, expect, it } from 'vitest';
import { RateLimiter, clientKey } from './rateLimit';

describe('RateLimiter', () => {
  it('allows a burst of perMin, then refuses, then refills over time', () => {
    let t = 0;
    const rl = new RateLimiter(3, () => t);
    expect([rl.allow('a'), rl.allow('a'), rl.allow('a'), rl.allow('a')]).toEqual([
      true,
      true,
      true,
      false
    ]);
    t += 20_000; // a third of a minute → one token back
    expect(rl.allow('a')).toBe(true);
    expect(rl.allow('a')).toBe(false);
  });

  it('keeps clients independent', () => {
    const rl = new RateLimiter(1, () => 0);
    expect(rl.allow('a')).toBe(true);
    expect(rl.allow('a')).toBe(false);
    expect(rl.allow('b')).toBe(true);
  });

  it('stays bounded under a flood of distinct keys', () => {
    const rl = new RateLimiter(1, () => 0);
    for (let i = 0; i < 10_050; i++) rl.allow(`k${i}`);
    expect(rl.size).toBeLessThanOrEqual(10_000);
  });
});

describe('clientKey', () => {
  it('prefers the Cloudflare client address, then the socket', () => {
    const cf = new Request('http://x/', { headers: { 'cf-connecting-ip': '203.0.113.9' } });
    expect(clientKey(cf, () => '10.0.0.1')).toBe('203.0.113.9');
    expect(clientKey(new Request('http://x/'), () => '10.0.0.1')).toBe('10.0.0.1');
    expect(
      clientKey(new Request('http://x/'), () => {
        throw new Error('no socket');
      })
    ).toBe('unknown');
  });
});

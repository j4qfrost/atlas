import { describe, expect, it } from 'vitest';
import { applySecurityHeaders, isEmbeddable, securityHeaders } from './securityHeaders';

describe('securityHeaders', () => {
  it('sets the baseline on every page', () => {
    const h = securityHeaders('/project/moot', true);
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['x-frame-options']).toBe('DENY');
    expect(h['cross-origin-resource-policy']).toBe('same-origin');
    expect(h['strict-transport-security']).toMatch(/max-age=\d+/);
  });

  it('only sends HSTS over TLS', () => {
    expect(securityHeaders('/', false)['strict-transport-security']).toBeUndefined();
  });

  it('lets other sites embed diagrams and card images, nothing else', () => {
    expect(isEmbeddable('/diagrams/moot/architecture.svg')).toBe(true);
    expect(isEmbeddable('/project/moot/og.png')).toBe(true);
    expect(isEmbeddable('/diagrams/moot/architecture.d2')).toBe(false);
    expect(isEmbeddable('/api/status/moot')).toBe(false);
    expect(
      securityHeaders('/diagrams/moot/architecture.svg', true)['cross-origin-resource-policy']
    ).toBe('cross-origin');
  });

  it('never overrides a header the route set itself', () => {
    const res = new Response('x', { headers: { 'x-frame-options': 'SAMEORIGIN' } });
    applySecurityHeaders(res, '/', true);
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });
});

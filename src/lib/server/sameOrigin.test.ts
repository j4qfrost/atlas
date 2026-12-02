import { describe, expect, it } from 'vitest';
import { isCrossSiteWrite } from './sameOrigin';

const url = new URL('http://atlas.example/api/studio/render');
const req = (method: string, headers: Record<string, string> = {}) =>
  new Request(url, { method, headers });

describe('isCrossSiteWrite', () => {
  it('never blocks safe methods', () => {
    for (const m of ['GET', 'HEAD', 'OPTIONS'])
      expect(isCrossSiteWrite(req(m, { origin: 'https://evil.example' }), url)).toBe(false);
  });

  it('refuses another site by Origin host or Sec-Fetch-Site', () => {
    expect(isCrossSiteWrite(req('POST', { origin: 'https://evil.example' }), url)).toBe(true);
    expect(isCrossSiteWrite(req('PUT', { 'sec-fetch-site': 'cross-site' }), url)).toBe(true);
    expect(isCrossSiteWrite(req('DELETE', { 'sec-fetch-site': 'same-site' }), url)).toBe(true);
    expect(isCrossSiteWrite(req('POST', { origin: 'null' }), url)).toBe(true); // opaque/sandboxed
  });

  it('allows the same host (any scheme) and header-less non-browser clients', () => {
    expect(isCrossSiteWrite(req('POST', { origin: 'https://atlas.example' }), url)).toBe(false);
    expect(
      isCrossSiteWrite(
        req('POST', { origin: 'http://atlas.example', 'sec-fetch-site': 'same-origin' }),
        url
      )
    ).toBe(false);
    expect(isCrossSiteWrite(req('POST'), url)).toBe(false);
  });
});

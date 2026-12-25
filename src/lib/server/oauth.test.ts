import { afterEach, describe, expect, it } from 'vitest';
import {
  authorizeUrl,
  enabledProviders,
  isAllowed,
  parseAllowlist,
  pkceChallenge,
  safeReturnTo
} from './oauth';
import { requestContext, requestView } from './requestView';
import { seal, unseal } from './session';

const SECRET = 'x'.repeat(40);
const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

describe('sealed cookies', () => {
  it('round-trips and expires', () => {
    const t = seal(SECRET, 'session', { login: 'a' }, 60, 1_000_000);
    expect(unseal<{ login: string }>(SECRET, 'session', t, 1_000_000)?.login).toBe('a');
    expect(unseal(SECRET, 'session', t, 1_000_000 + 61_000)).toBeNull();
  });
  it('rejects tampering, the wrong secret, and cross-purpose reuse', () => {
    const t = seal(SECRET, 'oauth-state', { login: 'a' }, 60);
    const [body, mac] = t.split('.');
    const forged = `${Buffer.from(JSON.stringify({ login: 'root', exp: 9e9 })).toString('base64url')}.${mac}`;
    expect(unseal(SECRET, 'oauth-state', forged)).toBeNull();
    expect(unseal('y'.repeat(40), 'oauth-state', t)).toBeNull();
    // a state cookie must never pass as a session
    expect(unseal(SECRET, 'session', t)).toBeNull();
    expect(unseal(SECRET, 'oauth-state', `${body}.`)).toBeNull();
    expect(unseal(SECRET, 'session', undefined)).toBeNull();
  });
});

describe('allowlist', () => {
  it('parses provider:who entries, ignoring junk', () => {
    const m = parseAllowlist('forgejo:J4qfrost, github:someone  discord:123 bogus nope:x github:');
    expect([...(m.get('forgejo') ?? [])]).toEqual(['j4qfrost']);
    expect([...(m.get('github') ?? [])]).toEqual(['someone']);
    expect([...(m.get('discord') ?? [])]).toEqual(['123']);
    expect(m.size).toBe(3);
  });
  it('matches login case-insensitively or the stable id, per provider', () => {
    const allow = 'forgejo:j4qfrost github:12345 discord:999';
    expect(isAllowed({ provider: 'forgejo', id: '1', login: 'J4QFROST' }, allow)).toBe(true);
    expect(isAllowed({ provider: 'github', id: '12345', login: 'renamed' }, allow)).toBe(true);
    expect(isAllowed({ provider: 'github', id: '1', login: 'j4qfrost' }, allow)).toBe(false);
    expect(isAllowed({ provider: 'discord', id: '999', login: 'x' }, allow)).toBe(true);
    expect(isAllowed({ provider: 'forgejo', id: '1', login: 'j4qfrost' }, '')).toBe(false);
  });
});

describe('redirects', () => {
  it('only keeps same-site relative return paths', () => {
    expect(safeReturnTo('/project/atlas?x=1')).toBe('/project/atlas?x=1');
    for (const bad of [
      'https://evil.example',
      '//evil.example',
      '/\\evil',
      'javascript:alert(1)',
      '/auth/logout',
      null
    ])
      expect(safeReturnTo(bad)).toBe('/');
  });
  it('builds a PKCE authorize URL against the public Forgejo, token calls go internal', () => {
    process.env.ATLAS_OAUTH_FORGEJO_ID = 'cid';
    process.env.ATLAS_OAUTH_FORGEJO_SECRET = 'sec';
    process.env.ATLAS_OAUTH_FORGEJO_URL = 'https://git.example/';
    process.env.ATLAS_ORIGIN = 'https://atlas.example';
    const u = new URL(authorizeUrl('forgejo', 'http://ignored', 'st', 'ver') ?? '');
    expect(u.origin + u.pathname).toBe('https://git.example/login/oauth/authorize');
    expect(u.searchParams.get('redirect_uri')).toBe('https://atlas.example/auth/callback/forgejo');
    expect(u.searchParams.get('code_challenge')).toBe(pkceChallenge('ver'));
    expect(u.searchParams.get('scope')).toBe('openid profile read:user read:repository');
    expect(enabledProviders()).toEqual([{ id: 'forgejo', label: 'Forgejo' }]);
    expect(authorizeUrl('github', 'http://x', 'st', 'ver')).toBeNull();
  });
});

describe('per-request view', () => {
  it('is scoped to the async context', async () => {
    expect(requestView()).toBeUndefined();
    const seen = await requestContext.run({ view: 'internal' }, async () => {
      await new Promise((r) => setTimeout(r, 1));
      return requestView();
    });
    expect(seen).toBe('internal');
    expect(requestView()).toBeUndefined();
  });
});

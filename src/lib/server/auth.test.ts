import { describe, expect, it } from 'vitest';
import { checkBasicAuth } from './auth.js';

const enc = (u: string, p: string) => `Basic ${Buffer.from(`${u}:${p}`).toString('base64')}`;

describe('checkBasicAuth', () => {
  it('accepts the correct user + password', () => {
    expect(checkBasicAuth(enc('guest', 'hunter2'), 'guest', 'hunter2')).toBe(true);
  });

  it('rejects a wrong password or user', () => {
    expect(checkBasicAuth(enc('guest', 'nope'), 'guest', 'hunter2')).toBe(false);
    expect(checkBasicAuth(enc('mallory', 'hunter2'), 'guest', 'hunter2')).toBe(false);
  });

  it('rejects missing / malformed headers', () => {
    expect(checkBasicAuth(null, 'guest', 'hunter2')).toBe(false);
    expect(checkBasicAuth('Bearer abc', 'guest', 'hunter2')).toBe(false);
    expect(checkBasicAuth('Basic !!!notbase64', 'guest', 'hunter2')).toBe(false);
    expect(
      checkBasicAuth(`Basic ${Buffer.from('noseparator').toString('base64')}`, 'g', 'p')
    ).toBe(false);
  });

  it('handles passwords that contain colons', () => {
    expect(checkBasicAuth(enc('guest', 'a:b:c'), 'guest', 'a:b:c')).toBe(true);
  });
});

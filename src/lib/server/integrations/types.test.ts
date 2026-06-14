import { describe, expect, it } from 'vitest';
import { energyForProject } from './grafana.js';
import { metaForProject } from './supabase.js';
import { dataOrNull, fail, ok } from './types.js';

describe('IntegrationResult envelope', () => {
  it('ok() wraps data', () => {
    expect(ok(42)).toEqual({ ok: true, data: 42 });
  });

  it('fail() carries a reason and omits offline unless set', () => {
    expect(fail('http 500')).toEqual({ ok: false, reason: 'http 500' });
    expect(fail('unreachable', true)).toEqual({ ok: false, reason: 'unreachable', offline: true });
  });

  it('dataOrNull() unwraps for nullable wire formats', () => {
    expect(dataOrNull(ok('x'))).toBe('x');
    expect(dataOrNull(fail('stub'))).toBeNull();
  });

  it('v0.2 stub adapters fail with reason "stub" and never throw', async () => {
    expect(await energyForProject('atlas')).toEqual({ ok: false, reason: 'stub' });
    expect(await metaForProject('atlas')).toEqual({ ok: false, reason: 'stub' });
  });
});

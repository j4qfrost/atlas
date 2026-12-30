import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resumeManifest, resumePdf } from './tsuzuki.js';

beforeEach(() => {
  vi.stubEnv('TSUZUKI_URL', 'http://127.0.0.1:5802');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const MANIFEST = {
  schema_version: 1,
  generated_at: '2026-06-15',
  source_signals_generated_at: '2026-06-05',
  resumes: [
    {
      variant: 'mlPlatform',
      role: 'ml-platform',
      title: 'ML Platform',
      pdf: 'mlPlatform-resume.pdf',
      bytes: 13504,
      sha256: 'abc',
      included_bullet_count: 23,
      kept_slugs: ['comfrey'],
      dropped_slugs: ['chicory']
    }
  ]
};

describe('resumeManifest (graceful degradation)', () => {
  it('returns stub when TSUZUKI_URL is unset', async () => {
    vi.stubEnv('TSUZUKI_URL', '');
    expect(await resumeManifest()).toEqual({ ok: false, reason: 'stub' });
  });

  it('fails offline when the server is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));
    expect(await resumeManifest()).toEqual({ ok: false, reason: 'unreachable', offline: true });
  });

  it('fails (not offline) on a non-ok response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500 }));
    expect(await resumeManifest()).toEqual({ ok: false, reason: 'http 500' });
  });

  it('fails when the body is not a manifest', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }));
    expect(await resumeManifest()).toEqual({ ok: false, reason: 'invalid manifest' });
  });

  it('returns the manifest on success', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => MANIFEST }));
    expect(await resumeManifest()).toEqual({ ok: true, data: MANIFEST });
  });
});

describe('resumePdf (validation + proxy)', () => {
  it('rejects a filename that is not <variant>-resume.pdf', async () => {
    expect(await resumePdf('../../etc/passwd')).toEqual({ ok: false, reason: 'invalid name' });
    expect(await resumePdf('evil.pdf')).toEqual({ ok: false, reason: 'invalid name' });
  });

  it('returns stub when TSUZUKI_URL is unset', async () => {
    vi.stubEnv('TSUZUKI_URL', '');
    expect(await resumePdf('master-resume.pdf')).toEqual({ ok: false, reason: 'stub' });
  });

  it('fails offline when unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));
    expect(await resumePdf('master-resume.pdf')).toEqual({
      ok: false,
      reason: 'unreachable',
      offline: true
    });
  });

  it('returns the bytes on success', async () => {
    const bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46]); // %PDF
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => bytes.buffer })
    );
    const result = await resumePdf('master-resume.pdf');
    expect(result.ok).toBe(true);
    if (result.ok)
      expect(Array.from(new Uint8Array(result.data))).toEqual([0x25, 0x50, 0x44, 0x46]);
  });
});

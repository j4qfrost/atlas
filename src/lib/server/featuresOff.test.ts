// An empty service URL turns the feature off: no request, no wait, nothing queued.

import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('features turned off by an empty URL', () => {
  const fetchSpy = vi.fn();
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'atlas-off-'));
    vi.resetModules();
    vi.stubGlobal('fetch', fetchSpy.mockReset());
    vi.stubEnv('OLLAMA_URL', '');
    vi.stubEnv('FORGE_LEDGER_API', '');
    vi.stubEnv('ATLAS_EXPLAIN_API', '');
    vi.stubEnv('ATLAS_EXPLAIN_DIR', dir);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });

  it('search embeddings and session cards fail without a request', async () => {
    const { embedQuery } = await import('./integrations/ollama');
    const { sessionById } = await import('./integrations/ledger');
    const off = { ok: false, reason: 'not configured', offline: true };
    expect(await embedQuery('hello')).toEqual(off);
    expect(await sessionById('abc')).toEqual(off);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each(['public', 'internal'])('an unsaved explanation is unavailable (%s)', async (view) => {
    vi.stubEnv('ATLAS_VIEW', view);
    const { explain } = await import('./explain');
    const { parseD2 } = await import('../../../scripts/d2nodes.mjs');
    const { readFileSync } = await import('node:fs');
    const { SRC_DIR } = await import('../../../scripts/diagrams.mjs');
    const src = readFileSync(join(SRC_DIR, 'atlas', 'architecture.d2'), 'utf8');
    const node = [...parseD2(src).nodes.keys()][0] as string;
    expect(await explain('atlas', 'architecture', node)).toMatchObject({ status: 'unavailable' });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(readdirSync(dir)).toEqual([]);
  });
});

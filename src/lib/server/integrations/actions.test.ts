import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ciStatus } from './actions.js';

beforeEach(() => {
  vi.stubEnv('FORGEJO_URL', 'http://forgejo.test');
  vi.stubEnv('FORGEJO_TOKEN', 'tok');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('ciStatus (Forgejo Actions)', () => {
  it('reports the newest run', async () => {
    const fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          workflow_runs: [
            {
              index_in_repo: 7,
              status: 'failure',
              html_url: 'http://forgejo.test/j4qfrost/x/actions/runs/7'
            }
          ]
        })
      )
    );
    vi.stubGlobal('fetch', fetch);
    expect(await ciStatus('x')).toEqual({
      ok: true,
      data: {
        online: true,
        status: 'failure',
        build_number: 7,
        html_url: 'http://forgejo.test/j4qfrost/x/actions/runs/7'
      }
    });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('http://forgejo.test/api/v1/repos/j4qfrost/x/actions/runs?limit=1');
    expect(init.headers.authorization).toBe('token tok');
  });

  it('is online with no status when the repo has no runs', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"workflow_runs":[]}')));
    expect(await ciStatus('x')).toEqual({
      ok: true,
      data: { online: true, status: null, build_number: null, html_url: null }
    });
  });

  it('fails offline when Forgejo is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));
    expect(await ciStatus('x')).toEqual({ ok: false, reason: 'unreachable', offline: true });
  });

  it('fails (not offline) on an HTTP error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('nope', { status: 404 })));
    expect(await ciStatus('x')).toEqual({ ok: false, reason: 'runs http 404' });
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { Access } from './access';
import { findProject, publicProjects, refreshVisibility } from './data';
import { LiveVisibility } from './liveVisibility';
import { requestContext } from './requestView';

const repo = (name: string) => ({ name, repo: { forgejo: `https://git.example/me/${name}` } });
type Answer = 'public' | 'private' | 'unknown';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('LiveVisibility', () => {
  it('hides until Forgejo answers, then follows it, and keeps the last answer in an outage', async () => {
    let now = 0;
    const answers: Record<string, Answer> = { a: 'unknown', b: 'public' };
    const live = new LiveVisibility(
      [repo('a'), repo('b')],
      async (r) => answers[r.name],
      () => now
    );
    expect(live.hidden()).toEqual(['a', 'b']);
    await live.refresh();
    expect(live.hidden()).toEqual(['a']);

    now += 5_000; // an unanswered repo is retried soon
    answers.a = 'public';
    await live.refresh();
    expect(live.hidden()).toEqual([]);

    answers.b = 'private';
    now += 29_000;
    await live.refresh();
    expect(live.hidden()).toEqual([]); // still inside the interval
    now += 1_000;
    await live.refresh();
    expect(live.hidden()).toEqual(['b']);

    answers.a = 'unknown';
    answers.b = 'unknown';
    now += 30_000;
    await live.refresh();
    expect(live.hidden()).toEqual(['b']);
  });

  it('shares one round between concurrent requests', async () => {
    const check = vi.fn(async (): Promise<Answer> => 'public');
    const live = new LiveVisibility([repo('a')], check);
    await Promise.all([live.refresh(), live.refresh(), live.refresh()]);
    expect(check).toHaveBeenCalledTimes(1);
  });
});

describe('the public view with live visibility on', () => {
  const seen = (name: string, access = Access.anonymous()) =>
    requestContext.run({ view: 'public', access }, () => findProject(name));

  it('drops a project whose repo went private, for everyone without a grant', async () => {
    vi.stubEnv('ATLAS_LIVE_VISIBILITY', '1');
    vi.stubGlobal(
      'fetch',
      async (url: string) =>
        new Response('', {
          status: url.includes('/moot.git') ? 401 : 200,
          headers: { 'content-type': 'application/x-git-upload-pack-advertisement' }
        })
    );
    await refreshVisibility();
    expect(seen('atlas')?.visibility).toBe('public');
    expect(seen('moot')).toBeUndefined();
    expect(JSON.stringify(seen('atlas'))).not.toMatch(/\bmoot\b/);
    expect(publicProjects().map((p) => p.name)).not.toContain('moot');
    const reader = new Access('none', new Map([['j4qfrost/moot', 'read']]), true);
    expect(seen('moot', reader)?.visibility).toBe('internal');
  });
});

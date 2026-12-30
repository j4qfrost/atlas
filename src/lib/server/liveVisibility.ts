// Hide a project soon after its Forgejo repo stops being public, without waiting for the next
// `pnpm sync` and deploy. On with ATLAS_LIVE_VISIBILITY=1.
//
// Why poll: Forgejo sends no webhook when a repo's visibility changes (its `repository` event fires
// only on create, migrate and delete), so a listener would miss the one change that matters.
//
// It only ever hides. A repo that becomes public still appears through a sync, because that is where
// its text and diagrams are checked for names of private projects.
//
// Checked on request, at most every TTL. No answer yet → hidden. Forgejo unreachable later → keep the
// last answer.

import { probe } from '../../../scripts/public-check.mjs';
import { repoSlug } from './access';

const TTL = 30_000;
const RETRY = 5_000;

interface Repo {
  name: string;
  repo: { forgejo: string };
}
type Answer = 'public' | 'private' | 'unknown';

export class LiveVisibility {
  readonly #public = new Map<string, boolean>();
  #next = 0;
  #running: Promise<void> | null = null;

  constructor(
    private readonly repos: Repo[],
    private readonly check: (repo: Repo) => Promise<Answer>,
    private readonly now: () => number = Date.now
  ) {}

  /** Names from `repos` that must not be shown publicly right now. */
  hidden(): string[] {
    return this.repos.filter((r) => this.#public.get(r.name) !== true).map((r) => r.name);
  }

  /** Re-ask Forgejo when the last answers are too old. Concurrent callers share one round. */
  refresh(): Promise<void> {
    if (this.now() < this.#next) return Promise.resolve();
    this.#running ??= this.#round().finally(() => {
      this.#running = null;
    });
    return this.#running;
  }

  async #round(): Promise<void> {
    let unknown = false;
    await Promise.all(
      this.repos.map(async (r) => {
        const answer = await this.check(r);
        if (answer === 'unknown') {
          unknown = true;
          return;
        }
        if (this.#public.get(r.name) && answer === 'private')
          console.warn(`[visibility] ${r.name} is no longer public on Forgejo: hidden`);
        this.#public.set(r.name, answer === 'public');
      })
    );
    this.#next = this.now() + (unknown ? RETRY : TTL);
  }
}

export const liveVisibilityEnabled = () => process.env.ATLAS_LIVE_VISIBILITY === '1';

/** Ask Forgejo as an anonymous visitor, over the internal address when there is one. */
export function askForgejo(r: Repo): Promise<Answer> {
  const base = (process.env.FORGEJO_URL || 'https://git.legionofweird.dev').replace(/\/+$/, '');
  const slug = repoSlug(r.repo.forgejo);
  return slug ? probe(`${base}/${slug}`) : Promise.resolve('private');
}

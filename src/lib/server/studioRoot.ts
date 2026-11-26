// Per-user studio checkouts. With several people editing, one shared working tree would mix
// their unsaved work and sweep someone else's edits into your commit. So in push mode (the box
// deploy) every editor gets their own git worktree of the studio clone, on their own branch:
//
//   ATLAS_ROOT                                  the base clone (object store; never edited directly)
//   ATLAS_STUDIO_WORKTREES/<slug>               one worktree per account (default <ATLAS_ROOT>/../worktrees)
//     branch  studio-<login>                    cut from origin/<ATLAS_STUDIO_BASE> on first edit
//     commit → push studio-<login> → PR into ATLAS_STUDIO_BASE
//
// Local mode (`pnpm dev`, a snowman checkout) keeps the single checkout: no studio root is set and
// the pipeline uses ROOT, exactly as before.
//
// The hook only computes the PATH (no git on ordinary page views); editor operations call
// ensureStudioRoot() first, which creates the worktree on demand.

import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { error } from '@sveltejs/kit';
import { ROOT } from '../../../scripts/diagrams.mjs';
import type { User } from './oauth';
import { requestContext } from './requestView';

export const pushMode = () => process.env.ATLAS_STUDIO_PUSH === '1';
export const studioBase = () => process.env.ATLAS_STUDIO_BASE || 'main';

// Let scripts/diagrams.mjs resolve the request's checkout (see ROOT_HOOK there).
// Only once the worktree exists — until then the base clone answers (e.g. projects.json lookups).
(globalThis as Record<symbol, unknown>)[Symbol.for('atlas.diagrams.root')] = () => {
  const p = requestContext.getStore()?.studioRoot;
  return p && existsSync(join(p, '.git')) ? p : undefined;
};

const worktreesDir = () =>
  resolve(process.env.ATLAS_STUDIO_WORKTREES ?? join(dirname(ROOT), 'worktrees'));

/** Filesystem- and ref-safe slug for an account: `<login>` lower-cased, plus the stable id. */
export function accountSlug(key: string, login: string): string {
  const base =
    login
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'user';
  const id = key
    .slice(key.indexOf(':') + 1)
    .replace(/[^a-z0-9]/gi, '')
    .slice(0, 20);
  const provider = key.slice(0, key.indexOf(':'));
  // forgejo ids are unique per instance; other providers get a provider prefix to avoid clashes
  return provider === 'forgejo' ? `${base}-${id}` : `${provider}-${base}-${id}`;
}

/**
 * The studio branch for an account. A flat `studio-<login>`, not `studio/<login>`: the legacy
 * shared `studio` branch already exists, and git can't have both `studio` and `studio/…` refs.
 */
export const branchFor = (login: string) =>
  `studio-${
    login
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^[-.]+|[-.]+$/g, '') || 'user'
  }`;

/** The worktree path + branch for a signed-in account, or undefined in local mode. Pure — no git. */
export function studioCheckoutFor(
  key: string,
  user: Pick<User, 'login'> | null
): { studioRoot: string; studioBranch: string } | undefined {
  if (!pushMode() || !user) return undefined;
  return {
    studioRoot: join(worktreesDir(), accountSlug(key, user.login)),
    studioBranch: branchFor(user.login)
  };
}

function git(cwd: string, args: string[], extraEnv: Record<string, string> = {}) {
  return new Promise<{ code: number; out: string }>((done) => {
    execFile(
      'git',
      args,
      {
        cwd,
        timeout: 60_000,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...extraEnv }
      },
      (err, stdout, stderr) =>
        done({
          code: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
          out: `${stdout}${stderr}`
        })
    );
  });
}

/** Env that authenticates git's HTTP to Forgejo without putting the token on a command line. */
export function authEnv(): Record<string, string> {
  const tok = process.env.ATLAS_STUDIO_GIT_TOKEN;
  if (!tok) return {};
  return {
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'http.extraHeader',
    GIT_CONFIG_VALUE_0: `Authorization: token ${tok}`
  };
}

const creating = new Map<string, Promise<void>>();

/**
 * Make sure this request's studio worktree exists (push mode). Reuses the remote branch when the
 * account already has one (e.g. an unmerged PR), else cuts it from the base. No-op in local mode.
 */
export async function ensureStudioRoot(): Promise<void> {
  const ctx = requestContext.getStore();
  const path = ctx?.studioRoot;
  if (!path || existsSync(join(path, '.git'))) return;
  const branch = ctx?.studioBranch;
  if (!branch) return;
  const running = creating.get(path);
  if (running) return running;
  const job = (async () => {
    await mkdir(dirname(path), { recursive: true });
    await git(ROOT, ['fetch', '--quiet', 'origin'], authEnv());
    const remote = await git(ROOT, ['rev-parse', '--verify', '--quiet', `origin/${branch}`]);
    const start = remote.code === 0 ? `origin/${branch}` : `origin/${studioBase()}`;
    const r = await git(ROOT, ['worktree', 'add', '--force', '-B', branch, path, start]);
    if (r.code !== 0) {
      console.error(`[studio] worktree for ${branch} failed: ${r.out.trim()}`);
      throw error(503, 'could not prepare your studio checkout — try again shortly');
    }
  })().finally(() => creating.delete(path));
  creating.set(path, job);
  return job;
}

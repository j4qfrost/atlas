// Server-only: the studio's git surface — status, per-file diff, and commit — scoped to the
// diagram paths (diagrams/, data/diagrams/, data/diagrams.json). Editing-gated like every write.
//
// Guard rails:
// - Only those pathspecs are ever staged or committed (`git commit -- <paths>`), so unrelated
//   work staged in the same checkout is never swept into a studio commit.
// - Never commits on the default branch (main/master) or a detached HEAD — branch first.
// - Local mode (default, e.g. a snowman checkout): never pushes — publishing stays a deliberate
//   step outside the browser.
// - Push mode (ATLAS_STUDIO_PUSH=1, the unified box deploy): every editor works in their OWN
//   worktree on branch `studio-<login>` (studioRoot.ts). Commit pushes that branch to Forgejo and
//   opens (or reuses) that editor's PR into ATLAS_STUDIO_BASE (default `main`); merging it is what
//   publishes. The branch fast-forwards to the base after each merge. The token
//   (ATLAS_STUDIO_GIT_TOKEN) reaches git via GIT_CONFIG_* env — never argv, never .git/config.
// - A commit only ever includes owners the editor can WRITE on Forgejo (diagrams/<owner>/ and
//   data/diagrams/<owner>/ for each), plus the shared manifest.
// - Takes the workspace forge-lock lease on `atlas` for the commit when forge-lock is installed,
//   and refuses (423) while another agent holds the primary tree.

import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { error } from '@sveltejs/kit';
import { SEGMENT_RE, root } from '../../../scripts/diagrams.mjs';
import type { FileStatus, GitState } from '$lib/studio/types';
import { assertEditable, canEdit } from './diagrams';
import { requestContext } from './requestView';
import { authEnv, pushMode, studioBase } from './studioRoot';

export type { FileStatus, GitState };

export const DIAGRAM_PATHS = ['diagrams', 'data/diagrams', 'data/diagrams.json'];
const PROTECTED = new Set(['main', 'master']);
const LOCK_RESOURCE = 'atlas';
const LOCK_OWNER = 'atlas-studio';

interface Run {
  code: number;
  stdout: string;
  stderr: string;
}

// ── push mode config ─────────────────────────────────────────────────────────────────────────

/** This editor's branch: their own in push mode, else the legacy shared one. */
const studioBranch = () =>
  requestContext.getStore()?.studioBranch || process.env.ATLAS_STUDIO_BRANCH || 'studio';

function run(
  cmd: string,
  args: string[],
  timeoutMs = 15_000,
  extraEnv: Record<string, string> = {}
): Promise<Run> {
  return new Promise((done) => {
    execFile(
      cmd,
      args,
      {
        cwd: root(),
        timeout: timeoutMs,
        maxBuffer: 8 * 1024 * 1024,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', ...extraEnv }
      },
      (err, stdout, stderr) => {
        const code = err ? (typeof err.code === 'number' ? err.code : 1) : 0;
        done({
          code,
          stdout: String(stdout),
          stderr: String(stderr || (err && !stdout ? err.message : ''))
        });
      }
    );
  });
}

const git = (...args: string[]) => run('git', args);

/** The owner a diagram path belongs to (null for the shared manifest). */
function ownerOfPath(path: string): string | null {
  const m = /^(?:data\/)?diagrams\/([^/]+)\//.exec(path);
  return m ? m[1] : null;
}

const SOURCE_RE = /^diagrams\/([^/]+)\/([^/]+)\.d2$/;

function idOf(path: string): string | null {
  const m = SOURCE_RE.exec(path);
  return m && SEGMENT_RE.test(m[1]) && SEGMENT_RE.test(m[2]) ? `${m[1]}/${m[2]}` : null;
}

// Push mode: after the studio PR merges (merge commit → the branch is an ancestor of the base),
// fast-forward the branch so new edits start from what's published. A diverged branch (unmerged
// commits) simply stays put. Throttled — the tree endpoint calls this on every refresh.
const lastSync = new Map<string, number>();
async function syncWithBase(): Promise<void> {
  if (!pushMode() || Date.now() - (lastSync.get(root()) ?? 0) < 60_000) return;
  lastSync.set(root(), Date.now());
  const f = await run('git', ['fetch', '--quiet', 'origin', studioBase()], 30_000, authEnv());
  if (f.code !== 0) return;
  // --ff-only refuses rather than merging; uncommitted saves survive unless they'd be overwritten
  await git('merge', '--ff-only', '--quiet', `origin/${studioBase()}`);
}

/** Branch + porcelain status of the diagram paths. Never throws: `available: false` off-git. */
export async function gitState(): Promise<GitState> {
  await assertEditable();
  await syncWithBase();
  const head = await git('rev-parse', '--abbrev-ref', 'HEAD');
  if (head.code !== 0)
    return {
      available: false,
      branch: null,
      protectedBranch: false,
      files: [],
      error: head.stderr.trim()
    };
  const branch = head.stdout.trim();
  const st = await git(
    'status',
    '--porcelain=v1',
    '-z',
    '--untracked-files=all',
    '--',
    ...DIAGRAM_PATHS
  );
  const files: FileStatus[] = [];
  // -z: "XY path\0", renames add "\0orig" — we don't pass -M, so no rename records.
  for (const rec of st.stdout.split('\0')) {
    if (rec.length < 4) continue;
    const path = rec.slice(3);
    // only show what this editor could commit (local mode: one checkout, possibly shared)
    const owner = ownerOfPath(path);
    if (owner && !canEdit(owner)) continue;
    files.push({ path, code: rec.slice(0, 2), id: idOf(path) });
  }
  return {
    available: true,
    branch,
    protectedBranch: branch === 'HEAD' || PROTECTED.has(branch),
    files,
    push: pushMode() ? { base: studioBase() } : null
  };
}

/** Unified diff of one diagram source against HEAD (untracked → whole file as added). */
export async function diagramDiff(owner: string, name: string): Promise<string> {
  await assertEditable();
  if (!SEGMENT_RE.test(owner) || !SEGMENT_RE.test(name) || !canEdit(owner))
    throw error(404, 'Not found');
  const rel = `diagrams/${owner}/${name}.d2`;
  const tracked = (await git('ls-files', '--error-unmatch', '--', rel)).code === 0;
  if (tracked) return (await git('diff', '--no-color', 'HEAD', '--', rel)).stdout;
  if (!existsSync(join(root(), rel))) return '';
  // --no-index exits 1 when files differ — that's the normal case here.
  return (await git('diff', '--no-color', '--no-index', '--', '/dev/null', rel)).stdout;
}

async function forgeLock(action: 'acquire' | 'release'): Promise<Run | null> {
  const r = await run(
    'forge-lock',
    [action, LOCK_RESOURCE, '--owner', LOCK_OWNER, '--ttl', '120'],
    10_000
  );
  // ENOENT → forge-lock isn't installed on this host: no fleet locking to honor.
  if (r.code !== 0 && /ENOENT|not found/.test(r.stderr) && !r.stdout) return null;
  return r;
}

export type CommitResult =
  | { ok: true; sha: string; summary: string; prUrl?: string; pushError?: string }
  | { ok: false; error: string };

export interface Author {
  name: string;
  email: string;
}

/** Find this editor's open studio→base PR, or open one. Returns its URL, or throws. */
async function ensurePullRequest(who?: string): Promise<string> {
  const api = process.env.ATLAS_STUDIO_FORGEJO_API?.replace(/\/+$/, '');
  const repo = process.env.ATLAS_STUDIO_REPO;
  const tok = process.env.ATLAS_STUDIO_GIT_TOKEN;
  if (!api || !repo || !tok) throw new Error('ATLAS_STUDIO_FORGEJO_API / _REPO / _GIT_TOKEN unset');
  const headers = { authorization: `token ${tok}`, 'content-type': 'application/json' };
  const r = await fetch(`${api}/repos/${repo}/pulls?state=open&limit=50`, {
    headers,
    signal: AbortSignal.timeout(10_000)
  });
  if (!r.ok) throw new Error(`list PRs: ${r.status}`);
  const open = (await r.json()) as {
    head: { ref: string };
    base: { ref: string };
    html_url: string;
  }[];
  const existing = open.find((p) => p.head.ref === studioBranch() && p.base.ref === studioBase());
  if (existing) return existing.html_url;
  const c = await fetch(`${api}/repos/${repo}/pulls`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      head: studioBranch(),
      base: studioBase(),
      title: who ? `docs(diagrams): studio edits by ${who}` : 'docs(diagrams): studio edits',
      body: `Diagram edits made in the atlas studio${who ? ` by **${who}**` : ''}. They touch only owners that account can write on Forgejo. Merging publishes them (CI re-checks every render).\n\nMerge with a **merge commit** (not squash) so the studio branch fast-forwards afterwards.`
    }),
    signal: AbortSignal.timeout(10_000)
  });
  if (!c.ok) throw new Error(`open PR: ${c.status} ${await c.text()}`);
  return ((await c.json()) as { html_url: string }).html_url;
}

/**
 * Stage + commit ONLY the diagram paths on the current (non-default) branch. Local mode never
 * pushes; push mode pushes the studio branch and returns the PR URL. `author` (the signed-in
 * account) attributes the commit; the committer stays the checkout's identity.
 */
export async function commitDiagrams(message: string, author?: Author): Promise<CommitResult> {
  await assertEditable();
  const msg = message.trim();
  if (!msg) throw error(400, 'commit message required');
  if (msg.length > 4000) throw error(400, 'commit message too long');
  const state = await gitState();
  if (!state.available) return { ok: false, error: `not a git checkout: ${state.error ?? ''}` };
  if (state.protectedBranch)
    return {
      ok: false,
      error: `refusing to commit on ${state.branch} — create a branch in ${root()} first`
    };
  if (!state.files.length) return { ok: false, error: 'nothing to commit in diagrams/' };

  const lock = await forgeLock('acquire');
  if (lock && lock.code !== 0)
    throw error(423, `atlas is locked by another agent: ${(lock.stderr || lock.stdout).trim()}`);
  // exactly the changed files gitState kept — owners this editor can write, plus the manifest —
  // never someone else's work in a shared checkout
  const paths = state.files.map((f) => f.path);
  try {
    const add = await git('add', '-A', '--', ...paths);
    if (add.code !== 0) return { ok: false, error: add.stderr.trim() || 'git add failed' };
    const who: Record<string, string> = author
      ? { GIT_AUTHOR_NAME: author.name, GIT_AUTHOR_EMAIL: author.email }
      : {};
    const c = await run('git', ['commit', '-m', msg, '--', ...paths], 60_000, who);
    if (c.code !== 0)
      return { ok: false, error: (c.stderr || c.stdout).trim() || 'git commit failed' };
    const sha = (await git('rev-parse', '--short', 'HEAD')).stdout.trim();
    const summary = c.stdout.split('\n')[0] ?? '';
    if (!pushMode()) return { ok: true, sha, summary };
    // The commit is safe locally even if publishing fails — report, don't roll back.
    const p = await run(
      'git',
      ['push', '--quiet', 'origin', `HEAD:refs/heads/${studioBranch()}`],
      60_000,
      authEnv()
    );
    if (p.code !== 0)
      return { ok: true, sha, summary, pushError: (p.stderr || p.stdout).trim() || 'push failed' };
    try {
      return { ok: true, sha, summary, prUrl: await ensurePullRequest(author?.name) };
    } catch (e) {
      return { ok: true, sha, summary, pushError: e instanceof Error ? e.message : String(e) };
    }
  } finally {
    if (lock) await forgeLock('release');
  }
}

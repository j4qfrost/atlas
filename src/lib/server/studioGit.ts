// Server-only: the studio's git surface — status, per-file diff, and commit — scoped to the
// diagram paths (diagrams/, data/diagrams/, data/diagrams.json). Editing-gated like every write.
//
// Guard rails:
// - Only those pathspecs are ever staged or committed (`git commit -- <paths>`), so unrelated
//   work staged in the same checkout is never swept into a studio commit.
// - Never commits on the default branch (main/master) or a detached HEAD — branch first.
// - Never pushes. Publishing stays a deliberate step outside the browser.
// - Takes the workspace forge-lock lease on `atlas` for the commit when forge-lock is installed,
//   and refuses (423) while another agent holds the primary tree.

import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { error } from '@sveltejs/kit';
import { ROOT, SEGMENT_RE } from '../../../scripts/diagrams.mjs';
import type { FileStatus, GitState } from '$lib/studio/types';
import { assertEditable } from './diagrams';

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

function run(cmd: string, args: string[], timeoutMs = 15_000): Promise<Run> {
  return new Promise((done) => {
    execFile(
      cmd,
      args,
      {
        cwd: ROOT,
        timeout: timeoutMs,
        maxBuffer: 8 * 1024 * 1024,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' }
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

const SOURCE_RE = /^diagrams\/([^/]+)\/([^/]+)\.d2$/;

function idOf(path: string): string | null {
  const m = SOURCE_RE.exec(path);
  return m && SEGMENT_RE.test(m[1]) && SEGMENT_RE.test(m[2]) ? `${m[1]}/${m[2]}` : null;
}

/** Branch + porcelain status of the diagram paths. Never throws: `available: false` off-git. */
export async function gitState(): Promise<GitState> {
  assertEditable();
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
    files.push({ path, code: rec.slice(0, 2), id: idOf(path) });
  }
  return {
    available: true,
    branch,
    protectedBranch: branch === 'HEAD' || PROTECTED.has(branch),
    files
  };
}

/** Unified diff of one diagram source against HEAD (untracked → whole file as added). */
export async function diagramDiff(owner: string, name: string): Promise<string> {
  assertEditable();
  if (!SEGMENT_RE.test(owner) || !SEGMENT_RE.test(name)) throw error(404, 'Not found');
  const rel = `diagrams/${owner}/${name}.d2`;
  const tracked = (await git('ls-files', '--error-unmatch', '--', rel)).code === 0;
  if (tracked) return (await git('diff', '--no-color', 'HEAD', '--', rel)).stdout;
  if (!existsSync(join(ROOT, rel))) return '';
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
  | { ok: true; sha: string; summary: string }
  | { ok: false; error: string };

/** Stage + commit ONLY the diagram paths on the current (non-default) branch. Never pushes. */
export async function commitDiagrams(message: string): Promise<CommitResult> {
  assertEditable();
  const msg = message.trim();
  if (!msg) throw error(400, 'commit message required');
  if (msg.length > 4000) throw error(400, 'commit message too long');
  const state = await gitState();
  if (!state.available) return { ok: false, error: `not a git checkout: ${state.error ?? ''}` };
  if (state.protectedBranch)
    return {
      ok: false,
      error: `refusing to commit on ${state.branch} — create a branch in ${ROOT} first`
    };
  if (!state.files.length) return { ok: false, error: 'nothing to commit in diagrams/' };

  const lock = await forgeLock('acquire');
  if (lock && lock.code !== 0)
    throw error(423, `atlas is locked by another agent: ${(lock.stderr || lock.stdout).trim()}`);
  try {
    const add = await git('add', '-A', '--', ...DIAGRAM_PATHS);
    if (add.code !== 0) return { ok: false, error: add.stderr.trim() || 'git add failed' };
    const c = await run('git', ['commit', '-m', msg, '--', ...DIAGRAM_PATHS], 60_000);
    if (c.code !== 0)
      return { ok: false, error: (c.stderr || c.stdout).trim() || 'git commit failed' };
    const sha = (await git('rev-parse', '--short', 'HEAD')).stdout.trim();
    return { ok: true, sha, summary: c.stdout.split('\n')[0] ?? '' };
  } finally {
    if (lock) await forgeLock('release');
  }
}

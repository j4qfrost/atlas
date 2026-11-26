// git-index — list a repository's tracked files by reading `.git/index` directly.
//
// Replaces `git ls-files` for the explainer's "tracked files only" gate, without spawning git:
// running git inside a repo lets that repo's config execute commands (core.fsmonitor,
// core.hooksPath…), and a library would add ~46 packages. This reads bytes and runs nothing.
//
// Format (git/Documentation/gitformat-index.txt):
//   header   "DIRC" · u32 version · u32 entry count
//   entry    40 bytes of stat data · object id (20 B SHA-1 / 32 B SHA-256) · u16 flags
//            · [u16 extended flags, v3+ when flags & 0x4000] · NUL-terminated path
//            · v2/v3: NUL padding so the entry length is a multiple of 8
//   then     extensions (4-byte signature · u32 size · data) · trailing checksum of all above
//
// FAIL CLOSED: anything this reader doesn't fully understand returns null — the caller treats
// that as "no tracked files", never as a guess:
//   • version 4 (prefix-compressed paths)        • split index ("link" extension)
//   • sparse index ("sdir" / directory entries)  • bad magic, truncation, checksum mismatch
//   • an unknown REQUIRED extension (signature starting A–Z is optional; anything else required)

import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';

const STAT_BYTES = 40;
const MODE_DIR = 0o040000;

/** The git dir for a checkout: `.git/`, or the target of a `.git` file (worktrees/submodules). */
export function gitDir(repo) {
  const dotgit = join(repo, '.git');
  try {
    if (statSync(dotgit).isDirectory()) return dotgit;
    const m = readFileSync(dotgit, 'utf8').match(/^gitdir:\s*(.+?)\s*$/m);
    if (!m) return null;
    return isAbsolute(m[1]) ? m[1] : resolve(repo, m[1]);
  } catch {
    return null;
  }
}

/** Object-id width: 32 bytes when the repo uses SHA-256 (extensions.objectFormat), else 20. */
function hashBytes(dir) {
  const configs = [join(dir, 'config')];
  try {
    // linked worktrees keep config in the common dir
    const common = readFileSync(join(dir, 'commondir'), 'utf8').trim();
    configs.push(join(isAbsolute(common) ? common : resolve(dir, common), 'config'));
  } catch {
    /* not a linked worktree */
  }
  for (const c of configs) {
    try {
      if (/^\s*objectformat\s*=\s*sha256\s*$/im.test(readFileSync(c, 'utf8'))) return 32;
    } catch {
      /* no config here */
    }
  }
  return 20;
}

/**
 * Parse an index buffer. Returns tracked paths in index order (bytewise-sorted, as
 * `git ls-files` prints them, each path once even with merge-conflict stages), or null.
 */
export function parseIndex(buf, hashLen = 20) {
  if (buf.length < 12 + hashLen || buf.toString('latin1', 0, 4) !== 'DIRC') return null;
  const version = buf.readUInt32BE(4);
  if (version !== 2 && version !== 3) return null; // v4 = prefix-compressed paths → fail closed
  const count = buf.readUInt32BE(8);
  const end = buf.length - hashLen; // trailing checksum

  // Integrity: the trailer is the hash of everything before it (all zeros when the repo sets
  // index.skipHash — accepted, nothing to verify against).
  const trailer = buf.subarray(end);
  if (trailer.some((b) => b !== 0)) {
    const algo = hashLen === 32 ? 'sha256' : 'sha1';
    if (!createHash(algo).update(buf.subarray(0, end)).digest().equals(trailer)) return null;
  }

  const paths = [];
  let off = 12;
  for (let i = 0; i < count; i++) {
    const start = off;
    if (off + STAT_BYTES + hashLen + 2 > end) return null;
    const mode = buf.readUInt32BE(off + 24);
    off += STAT_BYTES + hashLen;
    const flags = buf.readUInt16BE(off);
    off += 2;
    if (flags & 0x4000) {
      if (version < 3) return null; // extended flag is invalid before v3
      off += 2;
    }
    const nul = buf.indexOf(0, off);
    if (nul < 0 || nul >= end) return null;
    const nameLen = flags & 0x0fff; // 0xfff = "too long to fit", trust the NUL instead
    if (nameLen !== 0x0fff && nul - off !== nameLen) return null;
    const path = buf.toString('utf8', off, nul);
    // sparse-index directory entry → this index doesn't list every file: fail closed
    if ((mode & 0o170000) === MODE_DIR || path.endsWith('/')) return null;
    // entries are padded with 1–8 NULs so their total length is a multiple of 8
    off = start + ((nul - start + 8) & ~7);
    if (off > end) return null;
    if (paths[paths.length - 1] !== path) paths.push(path); // conflict stages share a path
  }

  // Extensions: optional ones (signature starts A–Z) are skipped, except the two that mean
  // "entries live elsewhere"; any required extension we don't know → fail closed.
  while (off < end) {
    if (off + 8 > end) return null;
    const sig = buf.toString('latin1', off, off + 4);
    const size = buf.readUInt32BE(off + 4);
    if (sig === 'link' || sig === 'sdir') return null;
    if (!/^[A-Z]/.test(sig)) return null;
    off += 8 + size;
  }
  return off === end ? paths : null;
}

/** Tracked files of the checkout at `repo`, or null when they can't be read with certainty. */
export function trackedPaths(repo) {
  const dir = gitDir(repo);
  if (!dir) return null;
  let buf;
  try {
    buf = readFileSync(join(dir, 'index'));
  } catch {
    return null;
  }
  return parseIndex(buf, hashBytes(dir));
}

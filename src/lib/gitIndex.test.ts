import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { parseIndex, trackedPaths } from '../../scripts/git-index.mjs';

// Build .git/index bytes by hand (gitformat-index) so every branch — including the fail-closed
// ones git rarely produces — is exercised without git, in CI's git-less image.
type Entry = { path: string; mode?: number; stage?: number; extended?: number };
function buildIndex(
  entries: Entry[],
  {
    version = 2,
    hashLen = 20,
    extensions = [] as { sig: string; data: Buffer }[],
    trailer = 'valid' as 'valid' | 'zero' | 'wrong'
  } = {}
): Buffer {
  const parts: Buffer[] = [];
  const header = Buffer.alloc(12);
  header.write('DIRC', 0, 'latin1');
  header.writeUInt32BE(version, 4);
  header.writeUInt32BE(entries.length, 8);
  parts.push(header);
  for (const e of entries) {
    const name = Buffer.from(e.path, 'utf8');
    const stat = Buffer.alloc(40);
    stat.writeUInt32BE(e.mode ?? 0o100644, 24);
    const oid = Buffer.alloc(hashLen, 0xab);
    const ext = e.extended !== undefined;
    const flags = Buffer.alloc(2);
    flags.writeUInt16BE(((e.stage ?? 0) << 12) | (ext ? 0x4000 : 0) | Math.min(name.length, 0xfff));
    const extFlags = ext
      ? Buffer.from([(e.extended as number) >> 8, (e.extended as number) & 0xff])
      : Buffer.alloc(0);
    const fixed = 40 + hashLen + 2 + extFlags.length;
    const padded = (fixed + name.length + 8) & ~7;
    parts.push(stat, oid, flags, extFlags, name, Buffer.alloc(padded - fixed - name.length));
  }
  for (const x of extensions) {
    const h = Buffer.alloc(8);
    h.write(x.sig, 0, 'latin1');
    h.writeUInt32BE(x.data.length, 4);
    parts.push(h, x.data);
  }
  const body = Buffer.concat(parts);
  const digest =
    trailer === 'zero'
      ? Buffer.alloc(hashLen)
      : createHash(hashLen === 32 ? 'sha256' : 'sha1')
          .update(body)
          .digest();
  if (trailer === 'wrong') digest[0] ^= 0xff;
  return Buffer.concat([body, digest]);
}

const files = [{ path: 'README.md' }, { path: 'src/lib.rs' }, { path: 'ünï code/sp ace.txt' }];

describe('git index reader', () => {
  it('reads v2 paths in order, incl. utf-8 and spaces', () => {
    expect(parseIndex(buildIndex(files))).toEqual(files.map((f) => f.path));
  });

  it('reads v3 entries with extended flags (intent-to-add / skip-worktree)', () => {
    const idx = buildIndex([{ path: 'a', extended: 0x2000 }, { path: 'b' }], { version: 3 });
    expect(parseIndex(idx)).toEqual(['a', 'b']);
  });

  it('handles SHA-256 object ids when told the width', () => {
    const idx = buildIndex(files, { hashLen: 32 });
    expect(parseIndex(idx, 32)).toEqual(files.map((f) => f.path));
    expect(parseIndex(idx, 20)).toBeNull(); // wrong width → misparse is caught, not guessed
  });

  it('paths longer than the 12-bit length field (0xFFF) use the NUL terminator', () => {
    const long = `${`${'d'.repeat(300)}/`.repeat(15)}f.txt`;
    expect(Buffer.byteLength(long)).toBeGreaterThan(0xfff);
    expect(parseIndex(buildIndex([{ path: long }]))).toEqual([long]);
  });

  it('lists a merge-conflicted path once across its stages', () => {
    const idx = buildIndex([
      { path: 'x', stage: 1 },
      { path: 'x', stage: 2 },
      { path: 'x', stage: 3 },
      { path: 'y' }
    ]);
    expect(parseIndex(idx)).toEqual(['x', 'y']);
  });

  it('skips optional extensions (TREE, UNTR…); accepts an all-zero trailer (index.skipHash)', () => {
    const idx = buildIndex(files, {
      extensions: [{ sig: 'TREE', data: Buffer.from('tree-cache-bytes') }],
      trailer: 'zero'
    });
    expect(parseIndex(idx)).toEqual(files.map((f) => f.path));
  });

  it.each([
    ['index v4 (prefix-compressed paths)', buildIndex(files, { version: 4 })],
    [
      'split index (link)',
      buildIndex(files, { extensions: [{ sig: 'link', data: Buffer.alloc(20) }] })
    ],
    [
      'sparse index (sdir)',
      buildIndex(files, { extensions: [{ sig: 'sdir', data: Buffer.alloc(0) }] })
    ],
    ['sparse directory entry', buildIndex([{ path: 'dir/', mode: 0o040000 }])],
    [
      'unknown required extension',
      buildIndex(files, { extensions: [{ sig: 'zzzz', data: Buffer.alloc(4) }] })
    ],
    ['checksum mismatch (corruption)', buildIndex(files, { trailer: 'wrong' })],
    ['extended flags in v2', buildIndex([{ path: 'a', extended: 0x2000 }])],
    ['bad magic', Buffer.from('NOPE0000000000000000000000000000')],
    ['truncated', buildIndex(files).subarray(0, 60)]
  ])('fails closed on %s', (_name, buf) => {
    expect(parseIndex(buf as Buffer)).toBeNull();
  });
});

// Parity with git itself, where git exists (snowman; skipped in CI's git-less image).
const hasGit = (() => {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

describe.skipIf(!hasGit)('git index reader vs `git ls-files` (needs git)', () => {
  it('matches git on this checkout', () => {
    const git = [
      ...new Set(
        execFileSync('git', ['ls-files', '-z']).toString('utf8').split('\0').filter(Boolean)
      )
    ];
    expect(trackedPaths('.')).toEqual(git);
  });
});

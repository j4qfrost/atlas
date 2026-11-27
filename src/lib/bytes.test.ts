import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fromBase64, fromUtf8, toBase64, utf8 } from './bytes.js';
import { decodeId, encodeId } from './d2id.js';
import { readJson, readJsonSync, sha256, writeAtomic, writeAtomicSync } from './server/fsx.js';

describe('bytes', () => {
  it('matches node for standard and url-safe base64, strings and bytes', () => {
    const bytes = Uint8Array.from({ length: 70_000 }, (_, i) => (i * 7) % 256); // > one chunk
    expect(toBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
    expect(toBase64(bytes, { url: true })).toBe(Buffer.from(bytes).toString('base64url'));
    expect(toBase64('héllo ✓')).toBe(Buffer.from('héllo ✓').toString('base64'));
  });

  it('decodes either alphabet, padded or not', () => {
    const bytes = Uint8Array.from([251, 255, 191, 0, 1]);
    expect(fromBase64(Buffer.from(bytes).toString('base64'))).toEqual(bytes);
    expect(fromBase64(Buffer.from(bytes).toString('base64url'))).toEqual(bytes);
    expect(() => fromBase64('not base64!')).toThrow();
  });

  it('round-trips UTF-8, and `fatal` rejects malformed input', () => {
    expect(fromUtf8(utf8('a → b'))).toBe('a → b');
    expect(fromUtf8(Uint8Array.from([0xff]))).toBe('�');
    expect(() => fromUtf8(Uint8Array.from([0xff]), { fatal: true })).toThrow();
  });
});

describe('d2id', () => {
  it('handles non-ASCII ids and rejects non-canonical base64', () => {
    expect(decodeId(encodeId('café.ü'))).toBe('café.ü');
    expect(decodeId('eA')).toBeNull(); // unpadded "x": d2 always pads
  });
});

describe('fsx', () => {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-fsx-'));

  it('sha256 hex and base64url', () => {
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256('abc', 'base64url')).toBe('ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0');
  });

  it('readJson: fallback on missing/malformed, throws without one', async () => {
    writeFileSync(join(dir, 'bad.json'), '{');
    expect(await readJson(join(dir, 'nope.json'), [])).toEqual([]);
    expect(readJsonSync(join(dir, 'bad.json'), null)).toBeNull();
    await expect(readJson(join(dir, 'nope.json'))).rejects.toThrow();
    expect(() => readJsonSync(join(dir, 'bad.json'))).toThrow();
  });

  it('writeAtomic creates the directory and leaves no temp file behind', async () => {
    await writeAtomic(join(dir, 'a', 'x.json'), '{"a":1}');
    writeAtomicSync(join(dir, 'b', 'y.json'), '[2]');
    expect(await readJson(join(dir, 'a', 'x.json'))).toEqual({ a: 1 });
    expect(readJsonSync(join(dir, 'b', 'y.json'))).toEqual([2]);
    expect(readdirSync(join(dir, 'a'))).toEqual(['x.json']);
  });
});

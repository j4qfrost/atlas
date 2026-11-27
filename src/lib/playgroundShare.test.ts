import { describe, expect, it } from 'vitest';
import { MAX_SOURCE, decodeShare, encodeShare } from './playgroundShare';

describe('playground share links', () => {
  it('round-trips source, including non-ASCII', async () => {
    const src = 'a -> b: "→ ünïcode ✓"\nc: {shape: cylinder}\n';
    const enc = await encodeShare(src);
    expect(enc).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(await decodeShare(`#d2=${enc}`)).toBe(src);
  });

  it('compresses typical diagrams well', async () => {
    const src = Array.from({ length: 40 }, (_, i) => `node${i} -> node${i + 1}: step ${i}`).join(
      '\n'
    );
    expect((await encodeShare(src)).length).toBeLessThan(src.length / 2);
  });

  it('refuses malformed fragments', async () => {
    expect(await decodeShare('')).toBeNull();
    expect(await decodeShare('#x=abc')).toBeNull();
    expect(await decodeShare('#d2=not*valid')).toBeNull();
    expect(await decodeShare('#d2=AAAA')).toBeNull();
  });

  it('refuses a decompression bomb past the cap', async () => {
    const bomb = await encodeShare('x'.repeat(MAX_SOURCE * 20));
    expect(bomb.length).toBeLessThan(5000);
    expect(await decodeShare(`#d2=${bomb}`)).toBeNull();
  });
});

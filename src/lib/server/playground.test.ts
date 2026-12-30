import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { beforeEach, describe, expect, it } from 'vitest';
import { GET as wasmRoute } from '../../routes/(site)/playground/d2.wasm/+server';
import { WORKER_GLUE, frameDocument, pickEncoding, playgroundAssets } from './playground';

const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
const wasm = Buffer.from('\0asm fake wasm bytes '.repeat(50));
const exec = 'globalThis.Go = class {};';

let pub: string;
function publish({
  wasmBytes = wasm,
  execText = exec,
  br = brotliCompressSync(wasm),
  pinnedWasm = sha(wasm)
} = {}) {
  const root = mkdtempSync(join(tmpdir(), 'atlas-pg-root-'));
  mkdirSync(join(root, 'vendor', 'd2js'), { recursive: true });
  writeFileSync(
    join(root, 'vendor', 'd2js', 'SHA256SUMS'),
    `${pinnedWasm}  pkg/dist/node-esm/d2.wasm\n${sha(exec)}  pkg/dist/node-esm/wasm_exec.js\n`
  );
  pub = mkdtempSync(join(tmpdir(), 'atlas-pg-pub-'));
  const d = join(pub, 'd2');
  mkdirSync(d);
  writeFileSync(join(d, 'd2.wasm'), wasmBytes);
  writeFileSync(join(d, 'd2.wasm.br'), br);
  writeFileSync(join(d, 'd2.wasm.gz'), gzipSync(wasm));
  writeFileSync(join(d, 'wasm_exec.js'), execText);
  writeFileSync(join(d, 'manifest.json'), JSON.stringify({ version: 'test', wasm: pinnedWasm }));
  process.env.ATLAS_PUBLISHED_ROOT = root;
  process.env.ATLAS_PUBLIC_DIR = pub;
}

beforeEach(() => {
  process.env.ATLAS_PUBLIC_DIR = mkdtempSync(join(tmpdir(), 'atlas-pg-empty-'));
});

describe('playgroundAssets', () => {
  it('serves assets that match the committed pins', async () => {
    publish();
    const a = await playgroundAssets();
    expect(a?.version).toBe('test');
    expect(a?.br).not.toBeNull();
    expect(a?.gz).not.toBeNull();
    expect(a?.wasmExec).toBe(exec);
  });

  it('is cacheable only at the URL of its own version', async () => {
    publish();
    const cached = async (query: string) => {
      const url = new URL(`https://atlas.test/playground/d2.wasm${query}`);
      const res = await wasmRoute({ request: new Request(url), url } as Parameters<
        typeof wasmRoute
      >[0]);
      await res.body?.cancel();
      return res.headers.get('cache-control');
    };
    expect(await cached(`?v=${sha(wasm).slice(0, 12)}`)).toMatch(/immutable/);
    expect(await cached('?v=next')).toBe('no-store');
    expect(await cached('')).toBe('no-store');
  });

  it('is absent when nothing is published', async () => {
    expect(await playgroundAssets()).toBeNull();
  });

  it('withholds a wasm that differs from the pin', async () => {
    publish({ wasmBytes: Buffer.from('tampered') });
    expect(await playgroundAssets()).toBeNull();
  });

  it('withholds a wasm_exec.js that differs from the pin', async () => {
    publish({ execText: 'fetch("https://evil.example")' });
    expect(await playgroundAssets()).toBeNull();
  });

  it('drops an encoding whose decoded bytes are not the pinned wasm', async () => {
    publish({ br: brotliCompressSync(Buffer.from('other')) });
    const a = await playgroundAssets();
    expect(a?.br).toBeNull();
    expect(a?.gz).not.toBeNull();
  });
});

describe('pickEncoding', () => {
  const both = { br: Buffer.from('b'), gz: Buffer.from('g') };
  it('prefers brotli, then gzip, then identity', () => {
    expect(pickEncoding('gzip, deflate, br', both)).toBe('br');
    expect(pickEncoding('gzip', both)).toBe('gzip');
    expect(pickEncoding('br;q=0, gzip', both)).toBe('gzip');
    expect(pickEncoding(null, both)).toBeNull();
    expect(pickEncoding('br', { br: null, gz: both.gz })).toBeNull();
  });
});

describe('frameDocument', () => {
  const origin = 'https://atlas.example';
  const url = `${origin}/playground/d2.wasm?v=abc`;
  const { html, csp } = frameDocument(origin, url, 'GO();</script><script>alert(1)');

  it('locks the renderer down: one fetch, no same-origin, only atlas may frame it', () => {
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain(`connect-src ${origin}/playground/d2.wasm`);
    expect(csp).toContain("'wasm-unsafe-eval'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).toContain('sandbox allow-scripts');
    expect(csp).not.toContain('allow-same-origin');
    expect(csp).toContain("frame-ancestors 'self'");
  });

  it('nonces its one executable script and embeds code only as inert base64 data', () => {
    const nonce = /'nonce-([^']+)'/.exec(csp)?.[1];
    expect(nonce).toBeTruthy();
    const executable = [
      ...html.matchAll(/<script(?![^>]*type="application\/(json|octet-stream)")[^>]*>/g)
    ];
    expect(executable).toHaveLength(1);
    expect(executable[0][0]).toContain(`nonce="${nonce}"`);
    expect(html).not.toContain('alert(1)'); // wasm_exec.js is base64, never raw markup
  });

  it('generates scripts that actually parse (they are code inside template strings)', () => {
    expect(() => new Function(WORKER_GLUE)).not.toThrow();
    const main = /<script nonce="[^"]+">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '';
    expect(main.length).toBeGreaterThan(100);
    expect(() => new Function(main)).not.toThrow();
  });

  it('only talks to its parent at the atlas origin', () => {
    expect(html).toContain(JSON.stringify(origin));
    expect(html).toContain('e.source !== parent || e.origin !== PARENT.origin');
    expect(WORKER_GLUE).not.toMatch(/new Function|eval\(|importScripts/);
  });
});

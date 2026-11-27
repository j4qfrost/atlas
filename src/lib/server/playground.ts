// The D2 playground's server side. It never renders: visitors' D2 runs in their own browser, in
// the pinned D2.js wasm (vendor/d2js). atlas only serves two things:
//
//   /playground/d2.wasm   the wasm, byte-verified against vendor/d2js/SHA256SUMS (committed pins)
//   /playground/frame     the renderer document, loaded in a sandboxed iframe (opaque origin)
//
// The frame is where untrusted input lives: anyone's D2 (including a shared #link) compiles and
// its SVG is displayed there, never in the atlas page. Its CSP allows wasm compilation and a
// blob: worker, and exactly ONE network request (the wasm). With no allow-same-origin it can't
// read atlas cookies, storage or APIs; the parent talks to it only through postMessage.
//
// Assets reach the box like the public resume: built on snowman (scripts/playground-assets.mjs),
// synced by forge's atlas-sync-private into ATLAS_PUBLIC_DIR/d2.

import { createHash, randomBytes } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { brotliDecompress, gunzip } from 'node:zlib';
import { PINNED, readPins } from '../../../scripts/playground-assets.mjs';

const unbr = promisify(brotliDecompress);
const ungz = promisify(gunzip);
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

export interface PlaygroundAssets {
  version: string;
  /** short content hash, for cache-busting URLs */
  tag: string;
  wasmExec: string;
  /** verified encodings held in memory; the raw wasm is read from disk on the rare miss */
  br: Buffer | null;
  gz: Buffer | null;
  rawPath: string;
}

const dir = () => join(process.env.ATLAS_PUBLIC_DIR ?? join(process.cwd(), 'public'), 'd2');
const pinsPath = () =>
  join(process.env.ATLAS_PUBLISHED_ROOT ?? process.cwd(), 'vendor', 'd2js', 'SHA256SUMS');

let cache: { key: string; p: Promise<PlaygroundAssets | null> } | null = null;

/**
 * The verified assets, or null when none are published or anything fails verification. Cached
 * until the synced manifest changes; verification (hash 43 MB + decode the encodings) runs once.
 */
export async function playgroundAssets(): Promise<PlaygroundAssets | null> {
  let key: string;
  try {
    // re-verify whenever the published files or the committed pins change (or move)
    const m = await stat(join(dir(), 'manifest.json'));
    const p = await stat(pinsPath());
    key = `${dir()}:${m.mtimeMs}:${m.size}:${pinsPath()}:${p.mtimeMs}`;
  } catch {
    return null;
  }
  if (cache?.key !== key) cache = { key, p: verify() };
  return cache.p;
}

async function verify(): Promise<PlaygroundAssets | null> {
  try {
    const d = dir();
    const pins = readPins(await readFile(pinsPath(), 'utf8'));
    const want = pins.get(PINNED.wasm);
    const manifest = JSON.parse(await readFile(join(d, 'manifest.json'), 'utf8'));
    if (!want || manifest.wasm !== want) throw new Error('manifest does not match the pinned wasm');
    const wasmExec = await readFile(join(d, 'wasm_exec.js'));
    if (sha(wasmExec) !== pins.get(PINNED.wasmExec)) throw new Error('wasm_exec.js not pinned');
    if (sha(await readFile(join(d, 'd2.wasm'))) !== want) throw new Error('d2.wasm not pinned');
    const encoded = async (file: string, decode: (b: Buffer) => Promise<Buffer>) => {
      try {
        const b = await readFile(join(d, file));
        return sha(await decode(b)) === want ? b : null;
      } catch {
        return null;
      }
    };
    return {
      version: String(manifest.version ?? 'unknown'),
      tag: want.slice(0, 12),
      wasmExec: wasmExec.toString('utf8'),
      br: await encoded('d2.wasm.br', unbr),
      gz: await encoded('d2.wasm.gz', ungz),
      rawPath: join(d, 'd2.wasm')
    };
  } catch (e) {
    console.error('[playground] assets withheld:', e instanceof Error ? e.message : e);
    return null;
  }
}

/** Pick the smallest verified encoding the client accepts. */
export function pickEncoding(
  accept: string | null,
  a: Pick<PlaygroundAssets, 'br' | 'gz'>
): 'br' | 'gzip' | null {
  const ok = (enc: string) =>
    new RegExp(`(^|[,\\s])${enc}(?![^,]*;\\s*q=0(\\.0*)?\\s*(,|$))`, 'i').test(accept ?? '');
  if (a.br && ok('br')) return 'br';
  if (a.gz && ok('gzip')) return 'gzip';
  return null;
}

// ── the sandboxed renderer document ──────────────────────────────────────────────────────────

/** Worker body, appended to wasm_exec.js in a blob: URL (no eval, no importScripts). */
export const WORKER_GLUE = `
let d2;
async function init(url) {
  const go = new Go();
  let instance;
  try {
    instance = (await WebAssembly.instantiateStreaming(fetch(url), go.importObject)).instance;
  } catch {
    const r = await fetch(url);
    instance = (await WebAssembly.instantiate(await r.arrayBuffer(), go.importObject)).instance;
  }
  go.run(instance);
  return self.d2;
}
// compile errors arrive as a JSON array of {errmsg: "index:L:C: msg"}; flatten to one per line
const flat = (m) => {
  try {
    const a = JSON.parse(m);
    if (Array.isArray(a)) return a.map((x) => x.errmsg || JSON.stringify(x)).join('\\n');
  } catch {}
  return String(m);
};
const unwrap = (s) => {
  const r = JSON.parse(s);
  if (r.error) throw new Error(flat(r.error.message));
  return r.data;
};
self.onmessage = async (e) => {
  const { id, type, data } = e.data || {};
  if (type === 'init') {
    try {
      d2 = await init(data.url);
      postMessage({ type: 'ready', version: unwrap(d2.version()) });
    } catch (err) {
      postMessage({ type: 'fatal', error: String((err && err.message) || err) });
    }
    return;
  }
  if (type !== 'render' || !d2) return;
  const t0 = performance.now();
  try {
    const c = unwrap(await d2.compile(JSON.stringify({ fs: { index: data.source }, options: data.options })));
    const b64 = unwrap(await d2.render(JSON.stringify({ diagram: c.diagram, options: { ...c.renderOptions, ...data.options, noXMLTag: true } })));
    const svg = new TextDecoder().decode(Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0)));
    postMessage({ id, type: 'result', svg, ms: Math.round(performance.now() - t0) });
  } catch (err) {
    postMessage({ id, type: 'error', error: String((err && err.message) || err) });
  }
};
`;

/** The frame's own script: owns the worker, renders the latest request, shows the SVG. */
const FRAME_MAIN = `
const PARENT = JSON.parse(document.getElementById('cfg').textContent);
const text = (id) => new TextDecoder().decode(Uint8Array.from(atob(document.getElementById(id).textContent.trim()), (c) => c.charCodeAt(0)));
const worker = new Worker(URL.createObjectURL(new Blob([text('wasm-exec'), '\\n', text('glue')], { type: 'text/javascript' })));
const stage = document.getElementById('stage');
const say = (m) => parent.postMessage(m, PARENT.origin);
let ready = false, busy = false, next = null, svg = '', fit = true;
function pump() {
  if (!ready || busy || !next) return;
  busy = true;
  worker.postMessage({ id: next.id, type: 'render', data: { source: next.source, options: next.options } });
  next = null;
}
worker.onmessage = (e) => {
  const m = e.data || {};
  if (m.type === 'ready') { ready = true; say({ type: 'ready', version: m.version }); pump(); return; }
  if (m.type === 'fatal') { say({ type: 'fatal', error: m.error }); return; }
  busy = false;
  if (m.type === 'result') {
    svg = m.svg;
    stage.innerHTML = svg;
    stage.classList.toggle('fit', fit);
    say({ type: 'rendered', id: m.id, ms: m.ms, bytes: svg.length });
  } else if (m.type === 'error') {
    say({ type: 'error', id: m.id, error: m.error });
  }
  pump();
};
worker.onerror = (e) => say({ type: 'fatal', error: e.message || 'renderer crashed' });
worker.postMessage({ type: 'init', data: { url: PARENT.wasm } });
addEventListener('message', (e) => {
  if (e.source !== parent || e.origin !== PARENT.origin) return;
  const m = e.data || {};
  if (m.type === 'render' && typeof m.source === 'string' && m.source.length <= 262144) {
    const o = m.options || {};
    next = { id: Number(m.id) || 0, source: m.source, options: {
      layout: ['dagre', 'elk', 'tala'].includes(o.layout) ? o.layout : 'elk',
      themeID: Number.isInteger(o.themeID) ? o.themeID : 0,
      sketch: o.sketch === true,
      pad: 40
    } };
    pump();
  } else if (m.type === 'fit') {
    fit = m.fit !== false;
    stage.classList.toggle('fit', fit);
  } else if (m.type === 'export') {
    say({ type: 'svg', svg });
  }
});
`;

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');

/**
 * The renderer document + the CSP it must be served with. `wasmUrl` is absolute: the worker runs
 * at a blob: URL, where a relative path wouldn't resolve.
 */
export function frameDocument(origin: string, wasmUrl: string, wasmExec: string) {
  const nonce = randomBytes(16).toString('base64');
  const cfg = JSON.stringify({ origin, wasm: wasmUrl }).replace(/</g, '\\u003c');
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>D2 renderer</title>
<style>
  html,body{margin:0;height:100%;background:#fff;font-family:system-ui,sans-serif}
  #stage{min-height:100%;display:flex;align-items:flex-start;justify-content:center;padding:12px;box-sizing:border-box}
  #stage.fit svg{max-width:100%;height:auto}
</style></head>
<body><div id="stage"></div>
<script type="application/json" id="cfg">${cfg}</script>
<script type="application/octet-stream" id="wasm-exec">${b64(wasmExec)}</script>
<script type="application/octet-stream" id="glue">${b64(WORKER_GLUE)}</script>
<script nonce="${nonce}">${FRAME_MAIN}</script>
</body></html>`;
  const csp = [
    "default-src 'none'",
    `script-src 'nonce-${nonce}' 'wasm-unsafe-eval' blob:`,
    'worker-src blob:',
    `connect-src ${wasmUrl.split('?')[0]}`,
    "style-src 'unsafe-inline'",
    'img-src data: blob:',
    'font-src data:',
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
    'sandbox allow-scripts'
  ].join('; ');
  return { html, csp };
}

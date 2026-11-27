#!/usr/bin/env node
// Prepare the D2 playground's browser assets from the pinned, reproducible D2.js build
// (vendor/d2js/build.sh → vendor/d2js/dist/d2js-*.tgz): d2.wasm + wasm_exec.js, each checked
// against the committed vendor/d2js/SHA256SUMS, plus brotli/gzip encodings of the wasm.
//
//   node scripts/playground-assets.mjs [--out public/d2]
//
// Runs on snowman (brotli q11 on the 43 MB wasm takes ~45 s, so it's skipped when the wasm
// hasn't changed); forge's atlas-sync-private ships public/d2/ to the box. The box re-verifies
// every byte against the same pins before serving (src/lib/server/playground.ts).

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const VENDOR = join(ROOT, 'vendor', 'd2js');
const sha = (b) => createHash('sha256').update(b).digest('hex');

/** `path → sha256` from vendor/d2js/SHA256SUMS. */
export function readPins(text) {
  const pins = new Map();
  for (const line of text.split('\n')) {
    const m = /^([0-9a-f]{64})\s+(\S+)$/.exec(line.trim());
    if (m) pins.set(m[2], m[1]);
  }
  return pins;
}

export const PINNED = {
  wasm: 'pkg/dist/node-esm/d2.wasm',
  wasmExec: 'pkg/dist/node-esm/wasm_exec.js'
};

function write(path, buf) {
  writeFileSync(`${path}.tmp`, buf);
  renameSync(`${path}.tmp`, path);
}

function main() {
  const i = process.argv.indexOf('--out');
  const out = resolve(i > 0 ? process.argv[i + 1] : join(ROOT, 'public', 'd2'));
  const pins = readPins(readFileSync(join(VENDOR, 'SHA256SUMS'), 'utf8'));
  const dist = join(VENDOR, 'dist');
  const tgz = existsSync(dist) && readdirSync(dist).find((f) => /^d2js-.*\.tgz$/.test(f));
  if (!tgz) {
    console.error('no vendor/d2js/dist/d2js-*.tgz — run vendor/d2js/build.sh first');
    process.exit(1);
  }
  const tarball = join(dist, tgz);
  if (sha(readFileSync(tarball)) !== pins.get(tgz)) {
    console.error(`${tgz} does not match SHA256SUMS — rebuild with vendor/d2js/build.sh`);
    process.exit(1);
  }
  const extract = (p) => execFileSync('tar', ['-xzOf', tarball, p], { maxBuffer: 256 << 20 });
  const wasm = extract(PINNED.wasm);
  const wasmExec = extract(PINNED.wasmExec);
  for (const [p, b] of [
    [PINNED.wasm, wasm],
    [PINNED.wasmExec, wasmExec]
  ]) {
    if (sha(b) !== pins.get(p)) {
      console.error(`${p} does not match SHA256SUMS`);
      process.exit(1);
    }
  }

  mkdirSync(out, { recursive: true });
  const manifestPath = join(out, 'manifest.json');
  const prev = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : null;
  const version = /^d2js-(.+)\.tgz$/.exec(tgz)?.[1] ?? 'unknown';
  if (prev?.wasm === pins.get(PINNED.wasm) && existsSync(join(out, 'd2.wasm.br'))) {
    console.log(`playground assets up to date (${version}) → ${out}`);
    return;
  }
  write(join(out, 'wasm_exec.js'), wasmExec);
  write(join(out, 'd2.wasm'), wasm);
  write(join(out, 'd2.wasm.gz'), gzipSync(wasm, { level: 9 }));
  write(
    join(out, 'd2.wasm.br'),
    brotliCompressSync(wasm, {
      params: {
        [constants.BROTLI_PARAM_QUALITY]: 11,
        [constants.BROTLI_PARAM_LGWIN]: 24,
        [constants.BROTLI_PARAM_SIZE_HINT]: wasm.length
      }
    })
  );
  // manifest last: the box treats a manifest that disagrees with the files as "not published"
  write(manifestPath, `${JSON.stringify({ version, wasm: pins.get(PINNED.wasm) }, null, 2)}\n`);
  console.log(`playground assets ${version} → ${out}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();

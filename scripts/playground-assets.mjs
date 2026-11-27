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
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { readJsonSync, sha256 as sha, writeAtomicSync as write } from '../src/lib/server/fsx.js';
import { ROOT, arg, isMain } from './cli.mjs';

const VENDOR = join(ROOT, 'vendor', 'd2js');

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

function main() {
  const out = resolve(arg('out', join(ROOT, 'public', 'd2')));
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

  const manifestPath = join(out, 'manifest.json');
  const prev = readJsonSync(manifestPath, null);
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

if (isMain(import.meta.url)) main();

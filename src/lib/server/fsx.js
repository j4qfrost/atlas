// Node-side file + hash helpers shared by the server and the scripts/ CLIs (plain ESM + JSDoc
// like merge.js, so node imports it directly). Server-only: never import from client code.

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

/**
 * @param {string | Uint8Array} data
 * @param {'hex' | 'base64url'} [encoding]
 */
export const sha256 = (data, encoding = 'hex') =>
  createHash('sha256').update(data).digest(encoding);

const REQUIRED = Symbol('required');

/**
 * Parse a JSON file. With a `fallback`, a missing or malformed file yields it; without, it throws.
 * @param {string} path
 * @param {unknown} [fallback]
 * @returns {Promise<any>}
 */
export async function readJson(path, fallback = REQUIRED) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (e) {
    if (fallback === REQUIRED) throw e;
    return fallback;
  }
}

/**
 * Synchronous {@link readJson}.
 * @param {string} path
 * @param {unknown} [fallback]
 * @returns {any}
 */
export function readJsonSync(path, fallback = REQUIRED) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    if (fallback === REQUIRED) throw e;
    return fallback;
  }
}

/** A per-process temp name beside the target, so concurrent writers never share one. */
const tmpFor = (/** @type {string} */ path) =>
  join(dirname(path), `.${basename(path)}.${process.pid}.tmp`);

/**
 * Write via temp file + rename (creating the directory), so readers and syncs never see a
 * half-written file.
 * @param {string} path
 * @param {string | Uint8Array} data
 */
export async function writeAtomic(path, data) {
  await mkdir(dirname(path), { recursive: true });
  const tmp = tmpFor(path);
  await writeFile(tmp, data);
  await rename(tmp, path);
}

/**
 * Synchronous {@link writeAtomic}.
 * @param {string} path
 * @param {string | Uint8Array} data
 */
export function writeAtomicSync(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = tmpFor(path);
  writeFileSync(tmp, data);
  renameSync(tmp, path);
}

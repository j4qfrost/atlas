// Boilerplate shared by the scripts/ CLIs.

import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The atlas checkout (this file lives in scripts/). */
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * The value after `--name` on the command line, else `fallback`.
 * @param {string} name
 * @param {string} fallback
 */
export function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && i + 1 < process.argv.length ? process.argv[i + 1] : fallback;
}

/**
 * True when the module at `metaUrl` (pass `import.meta.url`) is the script node was asked to run.
 * @param {string} metaUrl
 */
export const isMain = (metaUrl) =>
  !!process.argv[1] && resolve(process.argv[1]) === fileURLToPath(metaUrl);

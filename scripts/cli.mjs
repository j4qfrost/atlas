// Boilerplate shared by the scripts/ CLIs. Each runs its main() under `if (import.meta.main)`.

import { resolve } from 'node:path';

// On older Node `import.meta.main` is undefined, so every script would silently skip main()
// (and a timer like forge's atlas-sync-private would "succeed" having done nothing).
if (Number.parseInt(process.versions.node, 10) < 26) {
  throw new Error(`atlas needs Node >= 26 (this is ${process.version})`);
}

/** The atlas checkout (this file lives in scripts/). */
export const ROOT = resolve(import.meta.dirname, '..');

/**
 * The value after `--name` on the command line, else `fallback`.
 * @param {string} name
 * @param {string} fallback
 */
export function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && i + 1 < process.argv.length ? process.argv[i + 1] : fallback;
}

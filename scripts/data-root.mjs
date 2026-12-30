// Where project data lives. This repo holds code plus a small sample dataset; a real portfolio's
// data/ and diagrams/ live in a separate (private) repo with the same layout. First match wins:
//   1. ATLAS_ROOT
//   2. an `atlas-data` checkout next to this one
//   3. this repo's own sample
// Deploys copy the real data over the sample before building, so 3 applies there.

import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** @param {string} codeRoot */
export function dataRoot(codeRoot) {
  if (process.env.ATLAS_ROOT) return resolve(process.env.ATLAS_ROOT);
  const sibling = resolve(codeRoot, '..', 'atlas-data');
  return existsSync(join(sibling, 'data', 'projects.json')) ? sibling : codeRoot;
}

// The blurb-embedding snapshot (data/embeddings.json, ~1 MB), read from disk on first use instead
// of `import`ed: bundling it made the server build re-parse a giant JSON AST and OOM the CI step.
// The deploys run from the app root (snowman checkout / the image's /app), where data/ is present.

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT } from '../../../scripts/diagrams.mjs';

let embeddings: Promise<Record<string, number[]>> | null = null;

export function loadEmbeddings(): Promise<Record<string, number[]>> {
  embeddings ??= readFile(
    join(process.env.ATLAS_PUBLISHED_ROOT ?? ROOT, 'data', 'embeddings.json'),
    'utf8'
  )
    .then((s) => JSON.parse(s) as Record<string, number[]>)
    .catch(() => {
      embeddings = null; // retry next time; callers degrade (text search / sparser map)
      return {};
    });
  return embeddings;
}

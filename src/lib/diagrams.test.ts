// Staleness + integrity gate for the committed D2 diagrams. Runs in CI with no d2 binary:
// it only hashes sources against data/diagrams.json, so "edited a .d2 but forgot to re-render"
// fails the build instead of silently shipping an old SVG.

import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  OUT_DIR,
  SRC_DIR,
  knownProjects,
  orphanEntries,
  parseMeta,
  parseSourcePath,
  readManifest,
  sha256,
  staleSources,
  svgPath
} from '../../scripts/diagrams.mjs';

describe('committed diagrams', () => {
  it('every .d2 source is rendered and up to date (run `pnpm diagrams`)', async () => {
    const stale = (await staleSources()).map(
      (s: { project: string; name: string }) => `${s.project}/${s.name}`
    );
    expect(stale).toEqual([]);
  });

  it('no manifest entry outlives its source', async () => {
    expect(await orphanEntries()).toEqual([]);
  });

  it('every diagram belongs to a known project and its SVG matches the manifest', async () => {
    const known = knownProjects();
    for (const e of await readManifest()) {
      expect(known.has(e.project), `${e.project} not in data/projects.json`).toBe(true);
      const p = svgPath(e.project, e.name);
      expect(existsSync(p)).toBe(true);
      const svg = readFileSync(p, 'utf8');
      expect(sha256(svg)).toBe(e.svgSha);
      // rendered SVGs are embedded via <img>; they must never carry script
      expect(svg).not.toMatch(/<script|\son[a-z]+\s*=/i);
    }
  });
});

describe('parseSourcePath', () => {
  it('accepts diagrams/<project>/<name>.d2', () => {
    expect(parseSourcePath(`${SRC_DIR}/atlas/data-pipeline.d2`)).toEqual({
      project: 'atlas',
      name: 'data-pipeline'
    });
  });

  it.each([
    `${SRC_DIR}/atlas.d2`, // too shallow
    `${SRC_DIR}/atlas/sub/x.d2`, // too deep
    `${SRC_DIR}/atlas/notes.md`, // not d2
    `${SRC_DIR}/Atlas/x.d2`, // bad segment
    `${SRC_DIR}/../etc/x.d2`, // escapes
    `${OUT_DIR}/atlas/x.d2` // outside diagrams/
  ])('rejects %s', (p) => {
    expect(parseSourcePath(p)).toBeNull();
  });
});

describe('parseMeta', () => {
  it('reads title/caption from the leading comment block only', () => {
    const src = '# title: Pipeline\n# caption: How it flows\n\na -> b\n# title: ignored';
    expect(parseMeta(src, 'x')).toEqual({ title: 'Pipeline', caption: 'How it flows' });
  });

  it('falls back to the file name', () => {
    expect(parseMeta('a -> b', 'my-diagram')).toEqual({ title: 'my-diagram', caption: '' });
  });
});

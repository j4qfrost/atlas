// Staleness + integrity gate for the committed D2 diagrams. Runs in CI with no d2 binary:
// it only hashes sources against data/diagrams.json, so "edited a .d2 but forgot to re-render"
// fails the build instead of silently shipping an old SVG.

import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  NAMESPACES,
  OUT_DIR,
  SRC_DIR,
  isValidOwner,
  knownProjects,
  listSources,
  projectRepos,
  projectVisibility,
  publicLeaks,
  resolveLinks,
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

  it('every diagram belongs to a known project or namespace and its SVG matches the manifest', async () => {
    for (const e of await readManifest()) {
      expect(isValidOwner(e.project), `${e.project} not a project or namespace`).toBe(true);
      const p = svgPath(e.project, e.name);
      expect(existsSync(p)).toBe(true);
      const svg = readFileSync(p, 'utf8');
      expect(sha256(svg)).toBe(e.svgSha);
      // rendered SVGs are embedded via <img>; they must never carry script
      expect(svg).not.toMatch(/<script|\son[a-z]+\s*=/i);
      expect(svg).not.toMatch(/href="\s*(javascript|data|vbscript):/i);
    }
  });

  it('no diagram owned by a public project links to or names an internal one', async () => {
    const leaks: string[] = [];
    for (const s of await listSources()) {
      for (const l of publicLeaks(s.project, readFileSync(s.path, 'utf8'))) {
        leaks.push(`${s.project}/${s.name} ${l}`);
      }
    }
    expect(leaks).toEqual([]);
  });

  it('public diagrams never link to the private Forgejo', async () => {
    const forgejoBase = [...projectRepos().values()][0]?.forgejo.replace(/\/[^/]+$/, '') ?? '';
    const vis = projectVisibility();
    for (const e of await readManifest()) {
      if (vis.get(e.project) !== 'public' || !forgejoBase) continue;
      expect(readFileSync(svgPath(e.project, e.name), 'utf8')).not.toContain(forgejoBase);
    }
  });

  it('every manifest entry records the link-expanded render hash', async () => {
    for (const e of await readManifest())
      expect(e.renderSha, `${e.project}/${e.name}`).toMatch(/^[0-9a-f]{64}$/);
  });

  it('namespaces are never project names (no collisions)', () => {
    for (const ns of Object.keys(NAMESPACES)) expect(knownProjects().has(ns)).toBe(false);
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
    `${SRC_DIR}/__x/x.d2`, // only one leading underscore
    `${SRC_DIR}/../etc/x.d2`, // escapes
    `${OUT_DIR}/atlas/x.d2` // outside diagrams/
  ])('rejects %s', (p) => {
    expect(parseSourcePath(p)).toBeNull();
  });
});

const REPOS = new Map([
  ['pub', { forgejo: 'https://forge.example/me/pub', github: 'https://github.com/me/pub' }],
  ['priv', { forgejo: 'https://forge.example/me/priv', github: null }]
]);

describe('resolveLinks', () => {
  it('expands forgejo:/github:/repo:/project: shorthands and records linked projects', () => {
    const r = resolveLinks(
      'a {link: repo:pub}\nb {link: forgejo:priv}\nc {link: repo:priv}\nd {link: project:pub}',
      REPOS
    );
    expect(r.errors).toEqual([]);
    expect(r.source).toContain('link: "https://github.com/me/pub"');
    expect(r.source).toContain('link: "https://forge.example/me/priv"');
    expect(r.source.split('\n')[2]).toContain('https://forge.example/me/priv');
    expect(r.source).toContain('link: "/project/pub"');
    expect(r.projects).toEqual(['priv', 'pub']);
  });

  it('errors on unknown projects and github: without a remote, with line numbers', () => {
    const r = resolveLinks('x\na {link: github:priv}\nb {link: repo:nope}', REPOS);
    expect(r.errors).toEqual([
      expect.stringMatching(/^line 2: link github:priv/),
      expect.stringMatching(/^line 3: .*unknown project "nope"/)
    ]);
  });

  it('public owners: repo: falls back to the atlas page, forgejo: is refused', () => {
    const r = resolveLinks('a {link: repo:priv}\nb {link: forgejo:pub}', REPOS, {
      publicOwner: true
    });
    expect(r.source).toContain('link: "/project/priv"');
    expect(r.errors).toEqual([expect.stringMatching(/^line 2: forgejo:pub — Forgejo is private/)]);
  });

  it.each(['javascript:alert(1)', 'data:text/html,x', 'vbscript:x'])(
    'refuses unsafe link scheme %s',
    (href) => {
      expect(resolveLinks(`a {link: "${href}"}`, REPOS).errors).toHaveLength(1);
    }
  );

  it('a moved repo host changes the expanded render input (so staleness catches it)', () => {
    const moved = new Map([['priv', { forgejo: 'https://git.example.dev/me/priv', github: null }]]);
    const src = 'a {link: repo:priv}';
    expect(resolveLinks(src, REPOS).source).not.toBe(resolveLinks(src, moved).source);
  });

  it('allows http(s), site-relative and #anchor links', () => {
    const src = 'a {link: https://ollama.com}\nb {link: "/project/x"}\nc {link: "#top"}';
    expect(resolveLinks(src, REPOS).errors).toEqual([]);
  });
});

describe('publicLeaks', () => {
  const vis = new Map([
    ['pubproj', 'public'],
    ['secret-thing', 'internal'],
    ['notes', 'internal'],
    ['forked', 'upstream']
  ]);

  it('ignores non-public owners', () => {
    expect(publicLeaks('secret-thing', 'x {link: repo:secret-thing}', vis)).toEqual([]);
  });

  it('flags links to and mentions of internal projects in rendered lines', () => {
    const errs = publicLeaks('pubproj', 's: "secret-thing engine" {link: repo:secret-thing}', vis);
    expect(errs.some((e) => e.includes('links to internal project "secret-thing"'))).toBe(true);
    expect(errs.some((e) => e.includes('names internal project "secret-thing"'))).toBe(true);
  });

  it('ignores comments, generic-word names and public-upstream forks via github/repo', () => {
    const src = '# secret-thing is fine in a comment\nn: notes\nf: forked {link: github:forked}';
    expect(publicLeaks('pubproj', src, vis)).toEqual([]);
    expect(publicLeaks('pubproj', 'f: x {link: forgejo:forked}', vis)).toHaveLength(1);
  });

  it('matches whole names only (secret-thing ≠ secret-things-ish)', () => {
    expect(publicLeaks('pubproj', 'a: "a secret-thingamajig"', vis)).toEqual([]);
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

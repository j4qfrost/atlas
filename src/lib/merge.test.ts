import { describe, expect, it } from 'vitest';
import {
  CONFIDENTIAL,
  computeVisibility,
  isShowcaseCandidate,
  mergeProjects,
  normalizeSlug,
  projectForRoot
} from './merge.js';
import type { Group, Neighbor, ProjectRecord, RawProject, YmlTag } from './types.js';

const raw = (over: Partial<RawProject> = {}): RawProject => ({
  name: 'demo',
  path: 'demo',
  stack: 'rust',
  kind: 'app',
  domains: ['x'],
  substrates: ['y'],
  status: 'active',
  related: [],
  blurb: 'a demo',
  ...over
});

const yml = (over: Partial<YmlTag> = {}): YmlTag => ({
  language: 'rust',
  status: 'active',
  type: 'app',
  runtime: 'cli',
  scope: 'originated',
  ml_bound: false,
  at_protocol: false,
  public: true,
  ...over
});

describe('computeVisibility (remotes are the source of truth)', () => {
  it('is public when the source is readable + originated + active + not confidential', () => {
    expect(computeVisibility(raw(), yml(), true)).toBe('public');
  });

  it('ignores the yml public flag entirely — readability decides', () => {
    expect(computeVisibility(raw(), yml({ public: true }), false)).toBe('internal');
    expect(computeVisibility(raw(), yml({ public: false }), true)).toBe('public');
  });

  it('fails closed when readability is unknown or there is no yml entry', () => {
    expect(computeVisibility(raw(), yml(), undefined)).toBe('internal');
    expect(computeVisibility(raw(), undefined, true)).toBe('internal');
  });

  it('keeps forks/mirrors internal even when their source is readable (showcase policy)', () => {
    expect(computeVisibility(raw(), yml({ scope: 'fork' }), true)).toBe('internal');
    expect(computeVisibility(raw(), yml({ scope: 'mirror' }), true)).toBe('internal');
    expect(isShowcaseCandidate(raw(), yml({ scope: 'fork' }))).toBe(false);
  });

  it('is internal when deprecated/archived', () => {
    expect(computeVisibility(raw({ status: 'deprecated' }), yml(), true)).toBe('internal');
    expect(computeVisibility(raw(), yml({ status: 'archived' }), true)).toBe('internal');
  });

  it('keeps confidential projects internal even when readable', () => {
    const name = [...CONFIDENTIAL][0];
    expect(computeVisibility(raw({ name }), yml(), true)).toBe('internal');
  });
});

describe('mergeProjects', () => {
  const neighbors: Record<string, Neighbor[]> = {
    demo: Array.from({ length: 12 }, (_, i) => ({
      name: `n${i}`,
      score: 1 - i * 0.01,
      tag_overlap: [],
      hand_related: i === 0
    }))
  };
  const groups: Group[] = [{ label: 'g/one', members: ['demo', 'other'], cohesion: 0.8 }];

  it('merges yml fields, neighbours (top 8), group, and repo link', () => {
    const [rec] = mergeProjects({
      raw: [raw()],
      yml: { demo: yml({ notes: 'hi' }) },
      neighbors,
      groups,
      readable: { demo: true }
    });
    expect(rec.language).toBe('rust');
    expect(rec.notes).toBe('hi');
    expect(rec.visibility).toBe('public');
    expect(rec.neighbors).toHaveLength(8);
    expect(rec.group).toEqual({ label: 'g/one', cohesion: 0.8 });
    expect(rec.repo.forgejo).toContain('/j4qfrost/demo');
    expect(rec.repo.github).toBeNull();
  });

  it('tolerates a missing yml entry and missing neighbours/group', () => {
    const [rec] = mergeProjects({
      raw: [raw({ name: 'lonely' })],
      yml: {},
      neighbors: {},
      groups: []
    });
    expect(rec.language).toBeUndefined();
    expect(rec.neighbors).toEqual([]);
    expect(rec.group).toBeNull();
    expect(rec.visibility).toBe('internal');
  });

  it('sorts output by name', () => {
    const out = mergeProjects({
      raw: [raw({ name: 'zeta' }), raw({ name: 'alpha' })],
      yml: {},
      neighbors: {},
      groups: []
    });
    expect(out.map((r) => r.name)).toEqual(['alpha', 'zeta']);
  });
});

describe('normalizeSlug', () => {
  it('collapses non-alphanumerics and lowercases', () => {
    expect(normalizeSlug('-home-frosty-Projects-benchmarks-arnica')).toBe(
      'home-frosty-projects-benchmarks-arnica'
    );
  });

  it('is encoding-agnostic for underscores / case (matches forge share_links)', () => {
    // A path and the Claude dir-slug for it must normalize to the same key regardless of how
    // Claude encoded '_' or case.
    expect(normalizeSlug('-home-frosty-Projects-WoWee')).toBe(
      normalizeSlug('/home/frosty/Projects/WoWee')
    );
    expect(normalizeSlug('-home-frosty-Projects-_ops-tracker')).toBe(
      normalizeSlug('/home/frosty/Projects/_ops-tracker')
    );
  });
});

describe('projectForRoot', () => {
  const projects = [
    { name: 'atlas', path: 'atlas' },
    { name: 'arnica', path: 'benchmarks/arnica' },
    { name: 'WoWee', path: 'WoWee' }
  ] as ProjectRecord[];

  it('maps a session project_root dir-slug to its project (incl. nested + capitalized)', () => {
    expect(projectForRoot('-home-frosty-Projects-atlas', projects)?.name).toBe('atlas');
    expect(projectForRoot('-home-frosty-Projects-benchmarks-arnica', projects)?.name).toBe(
      'arnica'
    );
    expect(projectForRoot('-home-frosty-Projects-WoWee', projects)?.name).toBe('WoWee');
  });

  it('returns undefined for the workspace root or an unknown/empty slug', () => {
    expect(projectForRoot('-home-frosty-Projects', projects)).toBeUndefined();
    expect(projectForRoot('-home-frosty-Projects-nope', projects)).toBeUndefined();
    expect(projectForRoot(null, projects)).toBeUndefined();
  });
});

import { githubFromGitConfig, githubUrlFromRemote } from './merge.js';

describe('githubUrlFromRemote', () => {
  it.each([
    ['git@github.com:j4qfrost/atlas.git', 'https://github.com/j4qfrost/atlas'],
    ['https://github.com/chicory-dart/chicory.git', 'https://github.com/chicory-dart/chicory'],
    ['ssh://git@github.com/j4qfrost/marjoram.git', 'https://github.com/j4qfrost/marjoram'],
    ['https://tok@github.com/o/r', 'https://github.com/o/r']
  ])('%s', (remote, web) => expect(githubUrlFromRemote(remote)).toBe(web));

  it('ignores non-GitHub remotes', () => {
    expect(githubUrlFromRemote('forgejo:j4qfrost/atlas.git')).toBeNull();
    expect(githubUrlFromRemote('https://github.com.evil.test/o/r')).toBeNull();
  });
});

describe('githubFromGitConfig', () => {
  it('prefers a remote named github, then origin', () => {
    const cfg = `[core]\n\tbare = false\n[remote "origin"]\n\turl = git@github.com:up/stream.git\n[remote "github"]\n\turl = git@github.com:me/fork.git\n`;
    expect(githubFromGitConfig(cfg)).toBe('https://github.com/me/fork');
  });
  it('returns null without a github remote', () => {
    expect(githubFromGitConfig('[remote "origin"]\n\turl = forgejo:me/x.git\n')).toBeNull();
  });
});

// Snapshot pipeline: read the four ~/Projects metadata sources and write self-contained
// snapshots into atlas/data/ so the app never reaches outside its own tree at request time.
//
//   data/projects.json    merged ProjectRecord[] (the render model)
//   data/embeddings.json   { name: number[] } vectors (for semantic search)
//
// Run with `pnpm sync`. Source root is ATLAS_WORKSPACE_ROOT (default: the parent dir, i.e.
// ~/Projects when atlas lives at ~/Projects/atlas).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { githubFromGitConfig, isShowcaseCandidate, mergeProjects } from '../src/lib/merge.js';
import { resolveReadable } from './public-check.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(__dirname, '..');
const workspace = resolve(appRoot, process.env.ATLAS_WORKSPACE_ROOT ?? '..');
const dataDir = join(appRoot, 'data');

/** @param {string} rel */
function readJson(rel) {
  const p = join(workspace, rel);
  if (!existsSync(p)) throw new Error(`missing source file: ${p}`);
  return JSON.parse(readFileSync(p, 'utf8'));
}

/** @param {string} rel */
function readYaml(rel) {
  const p = join(workspace, rel);
  if (!existsSync(p)) throw new Error(`missing source file: ${p}`);
  return YAML.parse(readFileSync(p, 'utf8')) ?? {};
}

async function main() {
  const tags = readJson('project-tags.json');
  const raw = tags.projects ?? [];
  const yml = readYaml('projects-tags.yml');
  const neighbors = readJson('.project-index/neighbors.json');
  const groups = readJson('.project-index/groups.json');
  const rawEmbeddings = readJson('.project-index/embeddings.json');

  // GitHub web URL per project, read from each checkout's own .git/config (no network).
  /** @type {Record<string, string>} */
  const github = {};
  for (const p of raw) {
    const cfg = join(workspace, p.path, '.git', 'config');
    if (!existsSync(cfg)) continue;
    const url = githubFromGitConfig(readFileSync(cfg, 'utf8'));
    if (url) github[p.name] = url;
  }

  // Public vs private comes from the remotes, not from projects-tags.yml: probe the showcase
  // candidates' GitHub/Forgejo repos anonymously (scripts/public-check.mjs), then merge with
  // that fact. Non-candidates (forks, deprecated, confidential) stay internal regardless.
  const draft = mergeProjects({ raw, yml, neighbors, groups, github });
  const candidates = draft.filter((p) =>
    isShowcaseCandidate(
      raw.find((r) => r.name === p.name),
      yml[p.name]
    )
  );
  const { readable, unknown } = await resolveReadable(candidates);
  if (unknown.length) {
    console.error(
      `✗ couldn't reach the remotes of ${unknown.length} project(s) — refusing to guess visibility:\n${unknown.map((u) => `  ${u.name}: ${u.urls.join(', ')}`).join('\n')}\n  (network down or rate-limited? retry in a minute)`
    );
    process.exit(1);
  }
  const projects = mergeProjects({ raw, yml, neighbors, groups, github, readable });
  // Drift report: where the hand-edited yml disagrees with the remotes (fix with
  // projects-meta's `.project-index/remote_visibility.py --write`).
  for (const p of candidates) {
    const flag = yml[p.name]?.public === true;
    if (flag !== readable[p.name]) {
      console.warn(
        `⚠ ${p.name}: projects-tags.yml says public=${flag}, remotes say ${readable[p.name] ? 'readable' : 'private'} → ${readable[p.name] ? 'public' : 'internal'}`
      );
    }
  }

  // Flatten the { hash, vec } cache shape down to { name: vec } — atlas only needs the vectors.
  /** @type {Record<string, number[]>} */
  const embeddings = {};
  for (const [name, entry] of Object.entries(rawEmbeddings)) {
    if (entry && Array.isArray(entry.vec)) embeddings[name] = entry.vec;
  }

  if (!existsSync(dataDir)) mkdirSync(dataDir, { recursive: true });
  writeFileSync(join(dataDir, 'projects.json'), `${JSON.stringify(projects, null, 2)}\n`);
  writeFileSync(join(dataDir, 'embeddings.json'), `${JSON.stringify(embeddings)}\n`);

  const pub = projects.filter((p) => p.visibility === 'public').length;
  console.log(
    `synced ${projects.length} projects (${pub} public, ${projects.length - pub} internal) ` +
      `+ ${Object.keys(embeddings).length} embedding vectors, ${Object.keys(github).length} GitHub remotes -> data/`
  );
}

await main();

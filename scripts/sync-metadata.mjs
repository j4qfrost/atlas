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
import { githubFromGitConfig, mergeProjects } from '../src/lib/merge.js';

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

function main() {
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

  const projects = mergeProjects({ raw, yml, neighbors, groups, github });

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

main();

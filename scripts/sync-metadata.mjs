// Snapshot pipeline: read the four ~/Projects metadata sources and write self-contained
// snapshots into atlas/data/ so the app never reaches outside its own tree at request time.
//
//   data/projects.json    merged ProjectRecord[] (the render model)
//   data/embeddings.json   { name: number[] } vectors (for semantic search)
//
// Run with `pnpm sync`. Source root is ATLAS_WORKSPACE_ROOT (default: the parent dir, i.e.
// ~/Projects when atlas lives at ~/Projects/atlas).

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import YAML from 'yaml';
import { githubFromGitConfig, isShowcaseCandidate, mergeProjects } from '../src/lib/merge.js';
import { writeAtomicSync } from '../src/lib/server/fsx.js';
import { ROOT as appRoot } from './cli.mjs';
import { dataRoot } from './data-root.mjs';
import { resolveReadable } from './public-check.mjs';

const workspace = resolve(appRoot, process.env.ATLAS_WORKSPACE_ROOT ?? '..');
const root = dataRoot(appRoot);
if (root === appRoot) {
  throw new Error(
    'refusing to write project data into the code repo: set ATLAS_ROOT, or clone atlas-data next to this checkout'
  );
}
const dataDir = join(root, 'data');
/** Projects that never go public, whatever their repo says. */
const { confidential } = JSON.parse(readFileSync(join(dataDir, 'instance.json'), 'utf8'));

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

  // Public vs private comes from Forgejo, not from projects-tags.yml: probe the showcase
  // candidates' Forgejo repos anonymously (scripts/public-check.mjs), then merge with
  // that fact. Non-candidates (forks, deprecated, confidential) stay internal regardless.
  const draft = mergeProjects({ raw, yml, neighbors, groups, github, confidential });
  const candidates = draft.filter((p) =>
    isShowcaseCandidate(
      raw.find((r) => r.name === p.name),
      yml[p.name],
      confidential
    )
  );
  const { readable, unknown } = await resolveReadable(candidates);
  if (unknown.length) {
    console.error(
      `✗ couldn't reach the Forgejo repos of ${unknown.length} project(s) — refusing to guess visibility:\n${unknown.map((u) => `  ${u.name}: ${u.urls.join(', ')}`).join('\n')}\n  (network down or rate-limited? retry in a minute)`
    );
    process.exit(1);
  }
  const projects = mergeProjects({ raw, yml, neighbors, groups, github, readable, confidential });
  // Drift report: where the yml disagrees with Forgejo (fix with
  // projects-meta's `.project-index/remote_visibility.py --write`).
  for (const p of candidates) {
    const flag = yml[p.name]?.public === true;
    if (flag !== readable[p.name]) {
      console.warn(
        `⚠ ${p.name}: projects-tags.yml says public=${flag}, Forgejo says ${readable[p.name] ? 'readable' : 'private'} → ${readable[p.name] ? 'public' : 'internal'}`
      );
    }
  }

  // Flatten the { hash, vec } cache shape down to { name: vec } — atlas only needs the vectors.
  /** @type {Record<string, number[]>} */
  const embeddings = {};
  for (const [name, entry] of Object.entries(rawEmbeddings)) {
    if (entry && Array.isArray(entry.vec)) embeddings[name] = entry.vec;
  }

  writeAtomicSync(join(dataDir, 'projects.json'), `${JSON.stringify(projects, null, 2)}\n`);
  writeAtomicSync(join(dataDir, 'embeddings.json'), `${JSON.stringify(embeddings)}\n`);

  // the agent-access policy, reduced to what src/lib/server/abac.ts evaluates
  const policy = readYaml('abac-attributes.yml').projects ?? {};
  const abac = Object.fromEntries(
    Object.entries(policy).map(([name, a]) => [
      name,
      {
        secrets: a.secrets,
        agent_access: a.agent_access,
        mutation: a.mutation,
        criticality: a.criticality
      }
    ])
  );
  writeAtomicSync(join(dataDir, 'abac.json'), `${JSON.stringify(abac, null, 2)}\n`);

  const pub = projects.filter((p) => p.visibility === 'public').length;
  console.log(
    `synced ${projects.length} projects (${pub} public, ${projects.length - pub} internal) ` +
      `+ ${Object.keys(embeddings).length} embedding vectors, ${Object.keys(github).length} GitHub remotes -> data/`
  );
}

await main();

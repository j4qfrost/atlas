// Server-only: D2 diagrams. Sources live in diagrams/<owner>/<name>.d2, where <owner> is a
// project slug or a namespace (`portfolio` = cross-project maps, `ideas` = planning for future
// projects). The render pipeline (scripts/diagrams.mjs — CLI, dev hot-reload plugin, and the
// editor's save) writes committed SVGs to data/diagrams/ plus the data/diagrams.json manifest.
// Rendered output is read via fs — never `import`ed — so dev writes stay outside Vite's module
// graph (no full reloads).
//
// Visibility: a project diagram is served only when its project is visible in the current view
// (findProject); namespace diagrams (portfolio/ideas) are INTERNAL-ONLY. A public deploy never
// leaks an internal project's or a planning diagram.
//
// Editing (read/write/delete source, render on save) is INTERNAL-only and enabled under
// `pnpm dev` or when ATLAS_DIAGRAMS_EDIT=1 — set that only on an instance that runs from the git
// checkout (snowman), where saves land in the working tree to commit. Off on the Hetzner
// containers (no volume: edits would be lost on redeploy) and always off in the public view.

import { dev } from '$app/environment';
import { readFile, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { error } from '@sveltejs/kit';
import {
  NAMESPACES,
  ROOT,
  SEGMENT_RE,
  removeSource,
  renderSource
} from '../../../scripts/diagrams.mjs';
import { currentView, findProject, loadProjects } from './data';
import type { DiagramMeta } from '$lib/types';

export { NAMESPACES, SEGMENT_RE };

const SRC_DIR = join(ROOT, 'diagrams');
const OUT_DIR = join(ROOT, 'data', 'diagrams');
const MANIFEST = join(ROOT, 'data', 'diagrams.json');

export type Diagram = DiagramMeta & { v: string };

function safePath(base: string, owner: string, file: string): string {
  const p = resolve(base, owner, file);
  if (!p.startsWith(resolve(base) + sep)) throw error(400, 'path escapes diagrams dir');
  return p;
}

function assertId(owner: string, name: string): void {
  if (!SEGMENT_RE.test(owner) || !SEGMENT_RE.test(name)) throw error(404, 'Not found');
}

export const isNamespace = (owner: string): boolean => Object.hasOwn(NAMESPACES, owner);

/** Can the current view see diagrams owned by `owner`? */
export function ownerVisible(owner: string): boolean {
  if (isNamespace(owner)) return currentView() === 'internal';
  return Boolean(findProject(owner));
}

// ── editor gate ──────────────────────────────────────────────────────────────────────────────

/** The live editor: internal view, and either `pnpm dev` or ATLAS_DIAGRAMS_EDIT=1. */
export const editorEnabled = (): boolean =>
  currentView() === 'internal' && (dev || process.env.ATLAS_DIAGRAMS_EDIT === '1');

export function assertEditable(): void {
  if (!editorEnabled()) throw error(404, 'Not found');
}

// ── manifest ─────────────────────────────────────────────────────────────────────────────────

// Immutable for the life of a read-only process; re-read on every call while editing.
let cached: DiagramMeta[] | null = null;

async function manifest(): Promise<DiagramMeta[]> {
  if (cached && !dev && !editorEnabled()) return cached;
  try {
    cached = JSON.parse(await readFile(MANIFEST, 'utf8')) as DiagramMeta[];
  } catch {
    cached = [];
  }
  return cached;
}

const withVersion = (e: DiagramMeta): Diagram => ({ ...e, v: e.svgSha.slice(0, 12) });

/** Every diagram visible in the current view. */
export async function listDiagrams(): Promise<Diagram[]> {
  return (await manifest()).filter((e) => ownerVisible(e.project)).map(withVersion);
}

/** Diagrams owned by one (already view-checked) project or namespace. */
export async function diagramsFor(owner: string): Promise<Diagram[]> {
  return (await listDiagrams()).filter((e) => e.project === owner);
}

/** Visible diagrams that LINK to a project (e.g. portfolio maps that include it), excluding its own. */
export async function diagramsLinking(project: string): Promise<Diagram[]> {
  return (await listDiagrams()).filter(
    (e) => e.project !== project && (e.links ?? []).includes(project)
  );
}

export async function findDiagram(owner: string, name: string): Promise<Diagram | undefined> {
  assertId(owner, name);
  if (!ownerVisible(owner)) return undefined;
  const e = (await manifest()).find((d) => d.project === owner && d.name === name);
  return e && withVersion(e);
}

/** The rendered SVG, or a 404 when unknown / not visible in this view. */
export async function readDiagramSvg(owner: string, name: string): Promise<string> {
  if (!(await findDiagram(owner, name))) throw error(404, 'Not found');
  try {
    return await readFile(safePath(OUT_DIR, owner, `${name}.svg`), 'utf8');
  } catch {
    throw error(404, 'Not found');
  }
}

/** Owners a new diagram can be created under, namespaces first. */
export function diagramOwners(): { value: string; label: string }[] {
  return [
    ...Object.entries(NAMESPACES).map(([value, label]) => ({ value, label })),
    ...loadProjects().map((p) => ({ value: p.name, label: p.name }))
  ];
}

// ── editor surface ───────────────────────────────────────────────────────────────────────────

export function newDiagramTemplate(owner: string, name: string): string {
  const title = name.replaceAll('-', ' ');
  if (owner === 'ideas') {
    return `# title: ${title}
# caption: Ideation — a project that doesn't exist yet. Dashed = not built.

direction: down

problem: "Problem\\nwho hurts, and how?" {shape: page}
users: Users {shape: person}
idea: "${title}" {
  shape: hexagon
  style.stroke-dash: 3
}
components: Components (planned) {
  style.stroke-dash: 3
  core: core engine
  store: storage {shape: cylinder}
  ui: interface
}
reuse: "Reuse from the fleet" {
  # link existing projects with repo:<name> / forgejo:<name> / github:<name>
  atlas: atlas {link: repo:atlas}
}
risks: "Risks / unknowns" {shape: diamond}
m1: "Milestone 1\\n(definition of done)" {style.stroke-dash: 3}

users -> problem: feel
problem -> idea: motivates
idea -> components
components -> reuse: builds on
idea -> risks: de-risk first
risks -> m1
`;
  }
  if (owner === 'portfolio') {
    return `# title: ${title}
# caption: A cross-project map — every project node links to its repo.

direction: right

a: atlas {link: repo:atlas}
b: forge {link: repo:forge}

a -> b: reads ledger
`;
  }
  return `# title: ${title}
# caption: What this diagram shows for ${owner}.

direction: down

${owner}: ${owner} {
  link: repo:${owner}
  shape: hexagon
}
input: Input
output: Output

input -> ${owner}: ingest
${owner} -> output: produce
`;
}

/** The .d2 source, or null when the diagram doesn't exist yet (the editor then seeds a template). */
export async function readDiagramSource(owner: string, name: string): Promise<string | null> {
  assertEditable();
  assertId(owner, name);
  try {
    return await readFile(safePath(SRC_DIR, owner, `${name}.d2`), 'utf8');
  } catch {
    return null;
  }
}

export type SaveResult =
  | { ok: true; v: string; title: string; caption: string }
  | { ok: false; error: string };

/**
 * Write the .d2 source and render it synchronously (works without HMR, e.g. on the snowman
 * instance). A render error keeps the last good SVG; the source is saved either way so work in
 * progress is never lost. Under `pnpm dev` the watcher also pushes the result to other tabs.
 */
export async function saveDiagramSource(
  owner: string,
  name: string,
  source: string
): Promise<SaveResult> {
  assertEditable();
  assertId(owner, name);
  if (!ownerVisible(owner)) throw error(400, `unknown project or namespace "${owner}"`);
  if (source.length > 256 * 1024) throw error(413, 'diagram source too large');
  const { mkdir, writeFile } = await import('node:fs/promises');
  const p = safePath(SRC_DIR, owner, `${name}.d2`);
  await mkdir(resolve(p, '..'), { recursive: true });
  await writeFile(p, source.endsWith('\n') ? source : `${source}\n`);
  const r = await renderSource(owner, name);
  return r.ok
    ? { ok: true, v: r.svgSha.slice(0, 12), title: r.title, caption: r.caption }
    : { ok: false, error: r.error };
}

/** Delete a diagram: source, rendered SVG and manifest entry. */
export async function deleteDiagram(owner: string, name: string): Promise<void> {
  assertEditable();
  assertId(owner, name);
  await rm(safePath(SRC_DIR, owner, `${name}.d2`), { force: true });
  await removeSource(owner, name);
}

// Server-only: D2 portfolio diagrams. Sources live in diagrams/<project>/<name>.d2; the render
// pipeline (scripts/diagrams.mjs, `pnpm diagrams`, dev hot-reload plugin) writes committed SVGs
// to data/diagrams/ plus the data/diagrams.json manifest. Read via fs — never `import`ed — so the
// dev plugin's writes stay outside Vite's module graph (no full reloads).
//
// Visibility: a diagram is only served when its project is visible in the current view
// (findProject), so a public deploy never leaks an internal project's diagram.
//
// The source read/write helpers are the editor's surface: DEV + INTERNAL only (assertEditable).

import { dev } from '$app/environment';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { error } from '@sveltejs/kit';
import { currentView, findProject } from './data';
import type { DiagramMeta } from '$lib/types';

const ROOT = resolve(process.env.ATLAS_ROOT ?? process.cwd());
const SRC_DIR = join(ROOT, 'diagrams');
const OUT_DIR = join(ROOT, 'data', 'diagrams');
const MANIFEST = join(ROOT, 'data', 'diagrams.json');

/** Same rule as scripts/diagrams.mjs SEGMENT_RE — a single safe path segment. */
export const SEGMENT_RE = /^[a-z0-9][a-z0-9-]{0,79}$/;

function safePath(base: string, project: string, file: string): string {
  const p = resolve(base, project, file);
  if (!p.startsWith(resolve(base) + sep)) throw error(400, 'path escapes diagrams dir');
  return p;
}

function assertId(project: string, name: string): void {
  if (!SEGMENT_RE.test(project) || !SEGMENT_RE.test(name)) throw error(404, 'Not found');
}

// In prod the manifest is immutable for the life of the process; in dev it changes on every save.
let cached: DiagramMeta[] | null = null;

async function manifest(): Promise<DiagramMeta[]> {
  if (cached && !dev) return cached;
  try {
    cached = JSON.parse(await readFile(MANIFEST, 'utf8')) as DiagramMeta[];
  } catch {
    cached = [];
  }
  return cached;
}

const withVersion = (e: DiagramMeta) => ({ ...e, v: e.svgSha.slice(0, 12) });

/** Every diagram whose project is visible in the current view. */
export async function listDiagrams(): Promise<(DiagramMeta & { v: string })[]> {
  return (await manifest()).filter((e) => findProject(e.project)).map(withVersion);
}

/** Diagrams for one (already view-checked) project. */
export async function diagramsFor(project: string): Promise<(DiagramMeta & { v: string })[]> {
  return (await listDiagrams()).filter((e) => e.project === project);
}

/** The rendered SVG, or a 404 when unknown / not visible in this view. */
export async function readDiagramSvg(project: string, name: string): Promise<string> {
  assertId(project, name);
  if (!findProject(project)) throw error(404, 'Not found');
  if (!(await manifest()).some((e) => e.project === project && e.name === name)) {
    throw error(404, 'Not found');
  }
  try {
    return await readFile(safePath(OUT_DIR, project, `${name}.svg`), 'utf8');
  } catch {
    throw error(404, 'Not found');
  }
}

// ── editor surface (dev + internal only) ─────────────────────────────────────────────────────

/** True when the live editor is available: `pnpm dev`, internal view. Never on a deploy. */
export const editorEnabled = (): boolean => dev && currentView() === 'internal';

export function assertEditable(): void {
  if (!editorEnabled()) throw error(404, 'Not found');
}

export const NEW_DIAGRAM_TEMPLATE = (project: string, name: string) =>
  `# title: ${name.replaceAll('-', ' ')}
# caption: What this diagram shows for ${project}.

direction: right

source: Source
engine: ${project} {
  shape: hexagon
}
sink: Output

source -> engine: ingest
engine -> sink: render
`;

/** The .d2 source, or null when the diagram doesn't exist yet (the editor then seeds a template). */
export async function readDiagramSource(project: string, name: string): Promise<string | null> {
  assertEditable();
  assertId(project, name);
  try {
    return await readFile(safePath(SRC_DIR, project, `${name}.d2`), 'utf8');
  } catch {
    return null;
  }
}

/** Write the .d2 source; the dev watcher re-renders it and pushes the HMR update. */
export async function writeDiagramSource(project: string, name: string, source: string) {
  assertEditable();
  assertId(project, name);
  if (!findProject(project)) throw error(400, `unknown project "${project}"`);
  if (source.length > 256 * 1024) throw error(413, 'diagram source too large');
  const p = safePath(SRC_DIR, project, `${name}.d2`);
  await mkdir(dirname(p), { recursive: true });
  await writeFile(p, source.endsWith('\n') ? source : `${source}\n`);
}

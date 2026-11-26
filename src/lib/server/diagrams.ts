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
  listSources,
  parseMeta,
  publicLeaks,
  removeSource,
  renderBest,
  sha256,
  renderInput,
  renderSource
} from '../../../scripts/diagrams.mjs';
import { currentView, findProject, loadProjects } from './data';
import type { DiagramMeta } from '$lib/types';
import { parseDiagnostics } from '$lib/studio/diagnostics';
import type { Diagnostic, PreviewResult, StudioEntry } from '$lib/studio/types';

export type { Diagnostic, PreviewResult, StudioEntry };
export { parseDiagnostics };

export { NAMESPACES, SEGMENT_RE, sha256 };

// ROOT is where the studio reads and writes (a git checkout). On the unified box deploy that is a
// studio clone on a volume (ATLAS_ROOT) whose branch may hold edits that aren't merged yet — so
// readers who can't edit (the public) are served the PUBLISHED copy baked into the image instead
// (ATLAS_PUBLISHED_ROOT, = /app). Edits go live only when their PR merges and the image rebuilds.
const SRC_DIR = join(ROOT, 'diagrams');
const PUBLISHED_ROOT = process.env.ATLAS_PUBLISHED_ROOT
  ? resolve(process.env.ATLAS_PUBLISHED_ROOT)
  : ROOT;
const readRoot = () => (editorEnabled() ? ROOT : PUBLISHED_ROOT);
const outDir = () => join(readRoot(), 'data', 'diagrams');
const manifestPath = () => join(readRoot(), 'data', 'diagrams.json');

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

// The published manifest is immutable for the life of the process (cache it); the editable one
// is re-read on every call.
let publishedCache: DiagramMeta[] | null = null;

async function manifest(): Promise<DiagramMeta[]> {
  const editing = editorEnabled();
  // Cacheable only when nothing can write to what non-editors read: a separate published copy, or
  // an instance with editing off. (Same-root editing instances re-read so saves show up publicly.)
  const cacheable =
    !dev && !editing && (PUBLISHED_ROOT !== ROOT || process.env.ATLAS_DIAGRAMS_EDIT !== '1');
  if (publishedCache && cacheable) return publishedCache;
  let entries: DiagramMeta[];
  try {
    entries = JSON.parse(await readFile(manifestPath(), 'utf8')) as DiagramMeta[];
  } catch {
    entries = [];
  }
  if (cacheable) publishedCache = entries;
  return entries;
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
    return await readFile(safePath(outDir(), owner, `${name}.svg`), 'utf8');
  } catch {
    throw error(404, 'Not found');
  }
}

/**
 * The .d2 source of a diagram this view can see — the one its SVG was rendered from (published
 * copy for non-editors). Read-only and view-gated, unlike readDiagramSource (editor-only). The
 * node explainer reads author notes / anchors from it; comments never reach the client.
 */
export async function readVisibleSource(owner: string, name: string): Promise<string> {
  if (!(await findDiagram(owner, name))) throw error(404, 'Not found');
  try {
    return await readFile(safePath(join(readRoot(), 'diagrams'), owner, `${name}.d2`), 'utf8');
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
  source: string,
  /**
   * sha256 of the source the client started from (`null` = it expected a new file). When given and
   * the file on disk no longer matches — another tab, $EDITOR or an agent wrote it — refuse with
   * 409 instead of silently clobbering. Omitted → last write wins (the classic editor).
   */
  baseSha?: string | null
): Promise<SaveResult> {
  assertEditable();
  assertId(owner, name);
  if (!ownerVisible(owner)) throw error(400, `unknown project or namespace "${owner}"`);
  if (source.length > 256 * 1024) throw error(413, 'diagram source too large');
  const { mkdir, writeFile } = await import('node:fs/promises');
  const p = safePath(SRC_DIR, owner, `${name}.d2`);
  if (baseSha !== undefined) {
    const current = await readDiagramSource(owner, name);
    const currentSha = current === null ? null : sha256(current);
    if (currentSha !== baseSha)
      throw error(
        409,
        `${owner}/${name}.d2 changed on disk since you opened it — reload or overwrite`
      );
  }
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

// ── studio (full editor) ─────────────────────────────────────────────────────────────────────

// Preview renders spawn d2 on every pause in typing; cap concurrent processes so a burst of
// keystrokes (or several open tabs) can't fork-bomb the host.
const MAX_PREVIEWS = 2;
let inflight = 0;

/** Render source → SVG WITHOUT writing anything (the studio's live preview). */
export async function previewDiagram(owner: string, source: string): Promise<PreviewResult> {
  assertEditable();
  if (!SEGMENT_RE.test(owner) || !ownerVisible(owner))
    throw error(400, `unknown project or namespace "${owner}"`);
  if (source.length > 256 * 1024) throw error(413, 'diagram source too large');
  if (inflight >= MAX_PREVIEWS) throw error(429, 'renderer busy');
  inflight++;
  try {
    const linked = renderInput(owner, source);
    const problems = [...linked.errors, ...publicLeaks(owner, source)];
    if (problems.length) {
      const e = problems.join('\n');
      return { ok: false, error: e, diagnostics: parseDiagnostics(e) };
    }
    // same untangle pick as a save, so the preview is what gets committed
    const r = await renderBest(linked.source, { timeoutMs: 10_000 });
    if (!r.ok) return { ok: false, error: r.error, diagnostics: parseDiagnostics(r.error) };
    return { ok: true, svg: r.svg, ...parseMeta(source, 'untitled'), links: linked.projects };
  } finally {
    inflight--;
  }
}

/** Every editable source — including ones that never rendered — for the studio file tree. */
export async function studioEntries(): Promise<StudioEntry[]> {
  assertEditable();
  const byId = new Map((await manifest()).map((e) => [`${e.project}/${e.name}`, e]));
  return (await listSources())
    .filter((s) => ownerVisible(s.project))
    .map((s) => {
      const e = byId.get(`${s.project}/${s.name}`);
      return { project: s.project, name: s.name, title: e?.title ?? s.name, unrendered: !e };
    })
    .sort((a, b) => a.project.localeCompare(b.project) || a.name.localeCompare(b.name));
}

/**
 * Move/rename a diagram (optionally to another owner). Refuses to overwrite an existing one.
 * Writes + renders the new path first, then removes the old, so a failure never loses the source.
 */
export async function renameDiagram(
  from: { owner: string; name: string },
  to: { owner: string; name: string }
): Promise<SaveResult> {
  assertEditable();
  assertId(from.owner, from.name);
  if (!SEGMENT_RE.test(to.owner) || !SEGMENT_RE.test(to.name)) throw error(400, 'invalid name');
  if (from.owner === to.owner && from.name === to.name) throw error(400, 'same name');
  const source = await readDiagramSource(from.owner, from.name);
  if (source === null) throw error(404, 'Not found');
  if ((await readDiagramSource(to.owner, to.name)) !== null)
    throw error(409, `${to.owner}/${to.name} already exists`);
  const r = await saveDiagramSource(to.owner, to.name, source);
  await deleteDiagram(from.owner, from.name);
  return r;
}

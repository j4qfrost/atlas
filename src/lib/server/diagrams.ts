// Server-only: D2 diagrams. Sources live in diagrams/<owner>/<name>.d2, where <owner> is a
// project slug or a namespace (`portfolio` = cross-project maps, `ideas` = planning for future
// projects). The render pipeline (scripts/diagrams.mjs — CLI, dev hot-reload plugin, and the
// editor's save) writes committed SVGs to data/diagrams/ plus the data/diagrams.json manifest.
// Rendered output is read via fs — never `import`ed — so dev writes stay outside Vite's module
// graph (no full reloads).
//
// Access (access.ts — Forgejo is the source of truth): a diagram inherits its OWNER's level.
//   project <p>          → the viewer's level on p's Forgejo repo (public projects: read for all)
//   portfolio / ideas    → the viewer's level on the namespace repo (never public)
// read → view it; write → edit it in the studio.
//
// Editing (read/write/delete source, render on save) additionally needs the instance to allow it:
// `pnpm dev`, or ATLAS_DIAGRAMS_EDIT=1 on an instance with a git checkout to save into (the box's
// studio clone; each editor gets their own worktree there — see studioRoot.ts).

import { dev } from '$app/environment';
import { readFile, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { error } from '@sveltejs/kit';
import {
  NAMESPACES,
  ROOT,
  SEGMENT_RE,
  root,
  listSources,
  parseMeta,
  publicLeaks,
  removeSource,
  renderBest,
  sha256,
  renderInput,
  renderSource
} from '../../../scripts/diagrams.mjs';
import { atLeast, type Level } from './access';
import { currentAccess, loadProjects, projectLevel } from './data';
import { readJson } from './fsx.js';
import { ensureStudioRoot, pushMode } from './studioRoot';
import type { DiagramMeta } from '$lib/types';
import { publicSource, strayComments } from '$lib/diagramSource';
import { parseDiagnostics } from '$lib/studio/diagnostics';
import type { Diagnostic, PreviewResult, StudioEntry } from '$lib/studio/types';

export { NAMESPACES, SEGMENT_RE, sha256 };

// ROOT is where the studio reads and writes (a git checkout). On the unified box deploy that is a
// studio clone on a volume (ATLAS_ROOT) whose branch may hold edits that aren't merged yet — so
// readers who can't edit (the public) are served the PUBLISHED copy baked into the image instead
// (ATLAS_PUBLISHED_ROOT, = /app). Edits go live only when their PR merges and the image rebuilds.
const srcDir = () => join(root(), 'diagrams');
const PUBLISHED_ROOT = process.env.ATLAS_PUBLISHED_ROOT
  ? resolve(process.env.ATLAS_PUBLISHED_ROOT)
  : ROOT;
// Editors read their own checkout (so their saves show up for them); everyone else, and an editor
// whose per-user worktree doesn't exist yet, reads what's published.
const readRoot = () => {
  if (!editorEnabled()) return PUBLISHED_ROOT;
  const r = root();
  return pushMode() && r === ROOT ? PUBLISHED_ROOT : r;
};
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

/** The viewer's level on an owner (a project or a namespace). */
export function ownerLevel(owner: string): Level {
  return isNamespace(owner) ? currentAccess().namespace() : projectLevel(owner);
}

/** Can the viewer see diagrams owned by `owner`? */
export const ownerVisible = (owner: string): boolean => atLeast(ownerLevel(owner), 'read');

// ── editor gate ──────────────────────────────────────────────────────────────────────────────

/** This instance can save edits at all: `pnpm dev`, or ATLAS_DIAGRAMS_EDIT=1. */
const editingAvailable = () => dev || process.env.ATLAS_DIAGRAMS_EDIT === '1';

/** The studio is open to this viewer: editing is available and they can write SOME owner. */
export const editorEnabled = (): boolean => editingAvailable() && currentAccess().anyWrite;

/** Can the viewer edit diagrams owned by `owner`? */
export const canEdit = (owner: string): boolean =>
  editingAvailable() && atLeast(ownerLevel(owner), 'write');

/** 404 unless the studio is open to this viewer; prepares their worktree (push mode). */
export async function assertEditable(): Promise<void> {
  if (!editorEnabled()) throw error(404, 'Not found');
  await ensureStudioRoot();
}

/**
 * THE edit gate: {@link assertEditable} (404 for non-editors), a valid owner (+ name) id (400 —
 * only editors get this far), then write access on the owner: 403 when they can see it, 400 when
 * it's unknown/invisible to them. Every exported editor function calls this once; the unguarded
 * helpers below it are only reached through here.
 */
export async function assertCanEdit(owner: string, name?: string): Promise<void> {
  await assertEditable();
  if (!SEGMENT_RE.test(owner) || (name !== undefined && !SEGMENT_RE.test(name)))
    throw error(400, 'invalid diagram name');
  if (canEdit(owner)) return;
  if (ownerVisible(owner)) throw error(403, `you have read-only access to ${owner} on Forgejo`);
  throw error(400, `unknown project or namespace "${owner}"`);
}

// ── manifest ─────────────────────────────────────────────────────────────────────────────────

// The published manifest is immutable for the life of the process (cache it); the editable one
// is re-read on every call.
let publishedCache: DiagramMeta[] | null = null;

async function manifest(): Promise<DiagramMeta[]> {
  // Cacheable only when reading the published copy and nothing can write to it: a separate
  // published root, or an instance with editing off. (Same-root editing instances re-read.)
  const cacheable =
    !dev &&
    readRoot() === PUBLISHED_ROOT &&
    (PUBLISHED_ROOT !== ROOT || process.env.ATLAS_DIAGRAMS_EDIT !== '1');
  if (publishedCache && cacheable) return publishedCache;
  const entries: DiagramMeta[] = await readJson(manifestPath(), []);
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

/** `<base>/<owner>/<name>.<ext>` for a diagram this view can see; 404 when unknown / hidden / missing. */
async function readVisible(owner: string, name: string, base: string, ext: string) {
  if (!(await findDiagram(owner, name))) throw error(404, 'Not found');
  try {
    return await readFile(safePath(base, owner, `${name}.${ext}`), 'utf8');
  } catch {
    throw error(404, 'Not found');
  }
}

/** The rendered SVG, or a 404 when unknown / not visible in this view. */
export const readDiagramSvg = (owner: string, name: string): Promise<string> =>
  readVisible(owner, name, outDir(), 'svg');

/**
 * The .d2 source of a diagram this view can see — the one its SVG was rendered from (published
 * copy for non-editors). Read-only and view-gated, unlike readDiagramSource (editor-only). The
 * node explainer reads author notes / anchors from it; comments never reach the client.
 */
export const readVisibleSource = (owner: string, name: string): Promise<string> =>
  readVisible(owner, name, join(readRoot(), 'diagrams'), 'd2');

/**
 * The shareable source (viewer "Source" panel, `<name>.d2` download): {@link readVisibleSource}
 * with every author comment stripped (see $lib/diagramSource). Fails closed: if anything
 * comment-like survives, or a public owner's stripped source would trip the leak gate, it 404s
 * rather than serve it — the rendered SVG stays available either way.
 */
export async function readShareableSource(owner: string, name: string): Promise<string> {
  const out = publicSource(await readVisibleSource(owner, name));
  const problems = [...strayComments(out), ...publicLeaks(owner, out)];
  if (problems.length) {
    console.error(`[diagrams] withheld source of ${owner}/${name}: ${problems.join('; ')}`);
    throw error(404, 'Not found');
  }
  return out;
}

/** Owners the viewer can create diagrams under (write access), namespaces first. */
export function diagramOwners(): { value: string; label: string }[] {
  return [
    ...Object.entries(NAMESPACES).map(([value, label]) => ({ value, label })),
    ...loadProjects().map((p) => ({ value: p.name, label: p.name }))
  ].filter((o) => canEdit(o.value));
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

// Unguarded source I/O — only called after assertCanEdit.
async function readSource(owner: string, name: string): Promise<string | null> {
  try {
    return await readFile(safePath(srcDir(), owner, `${name}.d2`), 'utf8');
  } catch {
    return null;
  }
}

async function removeDiagram(owner: string, name: string): Promise<void> {
  await rm(safePath(srcDir(), owner, `${name}.d2`), { force: true });
  await removeSource(owner, name);
}

/** The .d2 source, or null when the diagram doesn't exist yet (the editor then seeds a template). */
export async function readDiagramSource(owner: string, name: string): Promise<string | null> {
  await assertCanEdit(owner, name);
  return readSource(owner, name);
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
  await assertCanEdit(owner, name);
  return writeSource(owner, name, source, baseSha);
}

async function writeSource(
  owner: string,
  name: string,
  source: string,
  baseSha?: string | null
): Promise<SaveResult> {
  if (source.length > 256 * 1024) throw error(413, 'diagram source too large');
  const { mkdir, writeFile } = await import('node:fs/promises');
  const p = safePath(srcDir(), owner, `${name}.d2`);
  if (baseSha !== undefined) {
    const current = await readSource(owner, name);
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
  await assertCanEdit(owner, name);
  await removeDiagram(owner, name);
}

// ── studio (full editor) ─────────────────────────────────────────────────────────────────────

// Preview renders spawn d2 on every pause in typing; cap concurrent processes so a burst of
// keystrokes (or several open tabs) can't fork-bomb the host.
const MAX_PREVIEWS = 2;
let inflight = 0;

/** Render source → SVG WITHOUT writing anything (the studio's live preview). */
export async function previewDiagram(owner: string, source: string): Promise<PreviewResult> {
  await assertCanEdit(owner);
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

/** Every source the viewer can edit — including never-rendered ones — for the studio tree. */
export async function studioEntries(): Promise<StudioEntry[]> {
  await assertEditable();
  const byId = new Map((await manifest()).map((e) => [`${e.project}/${e.name}`, e]));
  return (await listSources())
    .filter((s) => canEdit(s.project))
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
  await assertCanEdit(from.owner, from.name);
  await assertCanEdit(to.owner, to.name);
  if (from.owner === to.owner && from.name === to.name) throw error(400, 'same name');
  const source = await readSource(from.owner, from.name);
  if (source === null) throw error(404, 'Not found');
  if ((await readSource(to.owner, to.name)) !== null)
    throw error(409, `${to.owner}/${to.name} already exists`);
  const r = await writeSource(to.owner, to.name, source);
  await removeDiagram(from.owner, from.name);
  return r;
}

// Server-only: the workspace notes area — a place for operational notes to live, plus the
// GoDaddy → Cloudflare migration tracker. OWNER-ONLY: every exported private reader/writer calls
// requireOwner() itself (404 for anyone else), so no route can forget the gate. Only
// publicReports() / readPublicReport() are open, and they return `public: true` reports alone.
//
// Notes are flat markdown files under ATLAS_WORKSPACE_DIR. The migration tracker reads the
// existing operational workspace at ATLAS_MIGRATION_DIR (~/Projects/_ops-tracker) live.

import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import {
  type DomainStatus,
  type MigrationSummary,
  migrationSummary,
  parseInventory
} from '$lib/migration';
import { marked } from 'marked';
import { requireOwner } from './data';

const WORKSPACE_DIR =
  process.env.ATLAS_WORKSPACE_DIR ?? join(homedir(), 'Projects', 'atlas', 'workspace');
const MIGRATION_DIR =
  process.env.ATLAS_MIGRATION_DIR ?? join(homedir(), 'Projects', '_ops-tracker');
// Generated reports (feverfew sweeps, blue-team recs, infra cutover writeups, …) dropped here as
// flat markdown. Read-only + INTERNAL-ONLY — these carry security/infra detail, so the dir is
// gitignored (never committed, never on the public deploy). Seed by copying report .md files in.
const REPORTS_DIR =
  process.env.ATLAS_REPORTS_DIR ?? join(homedir(), 'Projects', 'atlas', 'reports');

export interface NoteMeta {
  slug: string;
  title: string;
  updated: string; // ISO
}

export interface Note extends NoteMeta {
  markdown: string;
  html: string;
}

/** Slug must be a safe, single path segment — guards against traversal into other dirs. */
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,79}$/;

export function slugify(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'note'
  );
}

/** `<dir>/<slug>.md`, refusing anything but a safe single segment. */
function mdPath(dir: string, slug: string): string {
  if (!SLUG_RE.test(slug)) throw new Error('invalid slug');
  const p = resolve(dir, `${slug}.md`);
  // Defense in depth: the resolved path must stay inside `dir`.
  if (!p.startsWith(resolve(dir) + sep)) throw new Error('path escapes its dir');
  return p;
}

interface MdFile {
  slug: string;
  markdown: string;
  updated: string;
}

/** One markdown file's text + mtime, or null when invalid / missing / unreadable. */
async function readMd(dir: string, slug: string): Promise<MdFile | null> {
  try {
    const p = mdPath(dir, slug);
    const [markdown, st] = await Promise.all([readFile(p, 'utf8'), stat(p)]);
    return { slug, markdown, updated: st.mtime.toISOString() };
  } catch {
    return null;
  }
}

/** First markdown heading or the slug, as a display title. */
function titleOf(slug: string, markdown: string): string {
  const m = markdown.match(/^#\s+(.+)$/m);
  return m ? m[1].trim() : slug;
}

/** The markdown files in `dir` (README excluded), newest first. Shared by notes + reports. */
async function listMarkdownDir(dir: string): Promise<MdFile[]> {
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch {
    return []; // dir not created yet
  }
  const slugs = entries
    .filter((f) => f.endsWith('.md') && f.toLowerCase() !== 'readme.md')
    .map((f) => basename(f, '.md'));
  const files = await Promise.all(slugs.map((slug) => readMd(dir, slug)));
  return files
    .filter((f): f is MdFile => f !== null)
    .sort((a, b) => b.updated.localeCompare(a.updated));
}

export async function listNotes(): Promise<NoteMeta[]> {
  requireOwner();
  return (await listMarkdownDir(WORKSPACE_DIR)).map(({ slug, markdown, updated }) => ({
    slug,
    title: titleOf(slug, markdown),
    updated
  }));
}

export async function readNote(slug: string): Promise<Note | null> {
  requireOwner();
  const f = await readMd(WORKSPACE_DIR, slug);
  if (!f) return null;
  return { ...f, title: titleOf(slug, f.markdown), html: await marked.parse(f.markdown) };
}

export async function writeNote(slug: string, markdown: string): Promise<void> {
  requireOwner();
  const { mkdir } = await import('node:fs/promises');
  await mkdir(WORKSPACE_DIR, { recursive: true });
  await writeFile(mdPath(WORKSPACE_DIR, slug), markdown, 'utf8');
}

// --- Reports: read-only rendered markdown artifacts (no edit/write surface) ---
//
// Reports are PRIVATE (internal-only) by default. A report opts into the public reports area by
// starting with a frontmatter block declaring `public: true`:
//
//   ---
//   public: true
//   ---
//   # Report title
//
// `publicReports()` / `readPublicReport()` are the gates for the public `/reports` route; the
// internal `/workspace/reports` area shows everything (with a public/private badge).

export interface ReportMeta extends NoteMeta {
  public: boolean;
}

export interface Report extends ReportMeta {
  html: string;
}

/**
 * Parse an optional leading `---`-fenced frontmatter block. Returns the visibility flag we care
 * about (just `public` today) plus the body with the frontmatter stripped so it isn't rendered.
 */
function parseReportMeta(markdown: string): { isPublic: boolean; body: string } {
  const m = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return { isPublic: false, body: markdown };
  const isPublic = /^[ \t]*public[ \t]*:[ \t]*true[ \t]*$/im.test(m[1]);
  return { isPublic, body: markdown.slice(m[0].length) };
}

function reportMeta({ slug, markdown, updated }: MdFile): ReportMeta & { body: string } {
  const { isPublic, body } = parseReportMeta(markdown);
  return { slug, title: titleOf(slug, body), updated, public: isPublic, body };
}

async function allReports(): Promise<ReportMeta[]> {
  return (await listMarkdownDir(REPORTS_DIR)).map((f) => {
    const { body: _, ...meta } = reportMeta(f);
    return meta;
  });
}

/** All reports (private + public), newest first. Owner only. */
export async function listReports(): Promise<ReportMeta[]> {
  requireOwner();
  return allReports();
}

/** Only the reports marked `public: true` — the safe set for the public `/reports` route. */
export async function publicReports(): Promise<ReportMeta[]> {
  return (await allReports()).filter((r) => r.public);
}

async function reportFile(slug: string): Promise<Report | null> {
  const f = await readMd(REPORTS_DIR, slug);
  if (!f) return null;
  const { body, ...meta } = reportMeta(f);
  return { ...meta, html: await marked.parse(body) };
}

/** One report, private or public. Owner only. */
export async function readReport(slug: string): Promise<Report | null> {
  requireOwner();
  return reportFile(slug);
}

/**
 * A report only if it is marked `public: true`, else null — the gate for the public `/reports`
 * route. A private report 404s even when requested by exact slug, independent of ATLAS_VIEW
 * (mirrors publicProjectForRoot for the /s share cards).
 */
export async function readPublicReport(slug: string): Promise<Report | null> {
  const r = await reportFile(slug);
  return r?.public ? r : null;
}

export interface MigrationData {
  domains: DomainStatus[];
  summary: MigrationSummary;
  runbookHtml: string;
  readmeHtml: string;
  pilotHtml: string;
  available: boolean;
}

async function readMaybe(path: string): Promise<string> {
  try {
    return await readFile(path, 'utf8');
  } catch {
    return '';
  }
}

/** Read the live migration workspace (~/Projects/_ops-tracker) and render its docs. */
export async function readMigration(): Promise<MigrationData> {
  requireOwner();
  const [inventoryCsv, runbook, readme, pilot] = await Promise.all([
    readMaybe(join(MIGRATION_DIR, 'inventory.csv')),
    readMaybe(join(MIGRATION_DIR, 'runbook.md')),
    readMaybe(join(MIGRATION_DIR, 'README.md')),
    readMaybe(join(MIGRATION_DIR, 'pilot.md'))
  ]);
  const domains = inventoryCsv ? parseInventory(inventoryCsv) : [];
  return {
    domains,
    summary: migrationSummary(domains),
    runbookHtml: runbook ? await marked.parse(runbook) : '',
    readmeHtml: readme ? await marked.parse(readme) : '',
    pilotHtml: pilot ? await marked.parse(pilot) : '',
    available: Boolean(inventoryCsv || runbook)
  };
}

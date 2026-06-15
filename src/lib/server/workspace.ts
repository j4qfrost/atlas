// Server-only: the workspace notes area — a place for operational notes to live, plus the
// GoDaddy → Cloudflare migration tracker. INTERNAL-ONLY (the routes call requireInternal()); this
// module is the only write surface in atlas, so it never runs on the public deploy.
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

function notePath(slug: string): string {
  if (!SLUG_RE.test(slug)) throw new Error('invalid note slug');
  const p = resolve(WORKSPACE_DIR, `${slug}.md`);
  // Defense in depth: the resolved path must stay inside the workspace dir.
  if (!p.startsWith(resolve(WORKSPACE_DIR) + sep)) throw new Error('path escapes workspace');
  return p;
}

/** First markdown heading or the slug, as a display title. */
function titleOf(slug: string, markdown: string): string {
  const m = markdown.match(/^#\s+(.+)$/m);
  return m ? m[1].trim() : slug;
}

/** List the markdown files in `dir` as sorted metadata (newest first). Shared by notes + reports. */
async function listMarkdownDir(dir: string): Promise<NoteMeta[]> {
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch {
    return []; // dir not created yet
  }
  const out: NoteMeta[] = [];
  for (const f of entries) {
    if (!f.endsWith('.md') || f.toLowerCase() === 'readme.md') continue;
    const slug = basename(f, '.md');
    if (!SLUG_RE.test(slug)) continue;
    try {
      const [md, st] = await Promise.all([readFile(join(dir, f), 'utf8'), stat(join(dir, f))]);
      out.push({ slug, title: titleOf(slug, md), updated: st.mtime.toISOString() });
    } catch {
      // skip unreadable
    }
  }
  return out.sort((a, b) => b.updated.localeCompare(a.updated));
}

export function listNotes(): Promise<NoteMeta[]> {
  return listMarkdownDir(WORKSPACE_DIR);
}

export async function readNote(slug: string): Promise<Note | null> {
  let markdown: string;
  let updated: string;
  try {
    const p = notePath(slug);
    markdown = await readFile(p, 'utf8');
    updated = (await stat(p)).mtime.toISOString();
  } catch {
    return null;
  }
  return {
    slug,
    title: titleOf(slug, markdown),
    markdown,
    html: await marked.parse(markdown),
    updated
  };
}

export async function writeNote(slug: string, markdown: string): Promise<void> {
  const { mkdir } = await import('node:fs/promises');
  await mkdir(WORKSPACE_DIR, { recursive: true });
  await writeFile(notePath(slug), markdown, 'utf8');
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

function reportPath(slug: string): string {
  if (!SLUG_RE.test(slug)) throw new Error('invalid report slug');
  const p = resolve(REPORTS_DIR, `${slug}.md`);
  // Defense in depth: the resolved path must stay inside the reports dir.
  if (!p.startsWith(resolve(REPORTS_DIR) + sep)) throw new Error('path escapes reports dir');
  return p;
}

/** All reports (private + public), newest first. Internal surfaces only. */
export async function listReports(): Promise<ReportMeta[]> {
  let entries: string[];
  try {
    entries = await readdir(REPORTS_DIR);
  } catch {
    return []; // dir not created yet
  }
  const out: ReportMeta[] = [];
  for (const f of entries) {
    if (!f.endsWith('.md') || f.toLowerCase() === 'readme.md') continue;
    const slug = basename(f, '.md');
    if (!SLUG_RE.test(slug)) continue;
    try {
      const [md, st] = await Promise.all([
        readFile(join(REPORTS_DIR, f), 'utf8'),
        stat(join(REPORTS_DIR, f))
      ]);
      const { isPublic, body } = parseReportMeta(md);
      out.push({
        slug,
        title: titleOf(slug, body),
        updated: st.mtime.toISOString(),
        public: isPublic
      });
    } catch {
      // skip unreadable
    }
  }
  return out.sort((a, b) => b.updated.localeCompare(a.updated));
}

/** Only the reports marked `public: true` — the safe set for the public `/reports` route. */
export async function publicReports(): Promise<ReportMeta[]> {
  return (await listReports()).filter((r) => r.public);
}

export async function readReport(slug: string): Promise<Report | null> {
  let markdown: string;
  let updated: string;
  try {
    const p = reportPath(slug);
    markdown = await readFile(p, 'utf8');
    updated = (await stat(p)).mtime.toISOString();
  } catch {
    return null;
  }
  const { isPublic, body } = parseReportMeta(markdown);
  return {
    slug,
    title: titleOf(slug, body),
    public: isPublic,
    html: await marked.parse(body),
    updated
  };
}

/**
 * A report only if it is marked `public: true`, else null — the gate for the public `/reports`
 * route. A private report 404s even when requested by exact slug, independent of ATLAS_VIEW
 * (mirrors publicProjectForRoot for the /s share cards).
 */
export async function readPublicReport(slug: string): Promise<Report | null> {
  const r = await readReport(slug);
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

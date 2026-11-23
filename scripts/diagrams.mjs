// D2 portfolio diagrams — the shared render pipeline.
//
//   diagrams/<project>/<name>.d2   (source, committed, hand- or MCP-authored)
//        │  d2 CLI (native Go binary — `go install oss.terrastruct.com/d2@v0.7.2`)
//        ▼
//   data/diagrams/<project>/<name>.svg  +  data/diagrams.json (manifest, committed)
//
// Plain ESM (no transpile) so three callers share it: this file's CLI (`pnpm diagrams`), the
// dev-only Vite hot-reload plugin (scripts/vite-plugin-d2.mjs), and the vitest staleness gate.
// Rendered SVGs are committed so CI + the Docker build never need the d2 binary — the manifest
// records each source's sha256 and a test fails when a source changed without a re-render.

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const SRC_DIR = join(ROOT, 'diagrams');
export const OUT_DIR = join(ROOT, 'data', 'diagrams');
export const MANIFEST = join(ROOT, 'data', 'diagrams.json');

/** Single safe path segment — guards every fs path built from a project/diagram name. */
export const SEGMENT_RE = /^[a-z0-9][a-z0-9-]{0,79}$/;

/** atlas is dark-only: D2 "Dark Mauve". A source can override via `vars: { d2-config: { theme-id } }`. */
const DEFAULT_THEME = '200';
const D2_BIN = process.env.ATLAS_D2_BIN ?? 'd2';

export const sha256 = (s) => createHash('sha256').update(s).digest('hex');

/** Project slugs known to the synced snapshot — a diagram must belong to a real project. */
export function knownProjects() {
  try {
    const projects = JSON.parse(readFileSync(join(ROOT, 'data', 'projects.json'), 'utf8'));
    return new Set(projects.map((p) => p.name));
  } catch {
    return new Set();
  }
}

/**
 * Map an absolute path under diagrams/ to {project, name}, or null when it is not a well-formed
 * diagram source (wrong depth, bad segment, not .d2).
 */
export function parseSourcePath(abs) {
  const rel = relative(SRC_DIR, abs);
  if (rel.startsWith('..')) return null;
  const parts = rel.split(sep);
  if (parts.length !== 2 || !parts[1].endsWith('.d2')) return null;
  const [project, file] = parts;
  const name = file.slice(0, -3);
  if (!SEGMENT_RE.test(project) || !SEGMENT_RE.test(name)) return null;
  return { project, name };
}

export function sourcePath(project, name) {
  if (!SEGMENT_RE.test(project) || !SEGMENT_RE.test(name)) throw new Error('invalid diagram id');
  return join(SRC_DIR, project, `${name}.d2`);
}

export function svgPath(project, name) {
  if (!SEGMENT_RE.test(project) || !SEGMENT_RE.test(name)) throw new Error('invalid diagram id');
  return join(OUT_DIR, project, `${name}.svg`);
}

/**
 * Display metadata from the source's leading comment block:
 *   # title: Data pipeline
 *   # caption: How `pnpm sync` turns workspace metadata into the render model.
 */
export function parseMeta(source, name) {
  const meta = { title: name, caption: '' };
  for (const line of source.split('\n')) {
    const t = line.trim();
    if (!t.startsWith('#')) break;
    const m = t.match(/^#\s*(title|caption)\s*:\s*(.+)$/i);
    if (m) meta[m[1].toLowerCase()] = m[2].trim();
  }
  return meta;
}

/**
 * Render D2 source → SVG via the d2 CLI over stdin/stdout. Never throws: returns
 * `{ ok: true, svg }` or `{ ok: false, error }` (d2's own line:col diagnostics, or "d2 not found").
 */
export function renderD2(source, { timeoutMs = 20_000 } = {}) {
  const args = ['--pad', '24', '--omit-version'];
  if (!/theme-id\s*:/.test(source)) args.push('--theme', DEFAULT_THEME);
  args.push('-', '-');
  return new Promise((done) => {
    let child;
    try {
      child = spawn(D2_BIN, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (e) {
      done({ ok: false, error: String(e) });
      return;
    }
    const out = [];
    const err = [];
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', (b) => out.push(b));
    child.stderr.on('data', (b) => err.push(b));
    child.on('error', (e) => {
      clearTimeout(timer);
      done({
        ok: false,
        error:
          e.code === 'ENOENT'
            ? `d2 not found (${D2_BIN}). Install: go install oss.terrastruct.com/d2@v0.7.2`
            : String(e)
      });
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      const svg = Buffer.concat(out).toString('utf8');
      if (code === 0 && svg.includes('<svg')) {
        done({ ok: true, svg });
        return;
      }
      const msg = Buffer.concat(err)
        .toString('utf8')
        .split('\n')
        // d2 prefixes diagnostics with "err: " and names stdin as "-"; keep line:col detail.
        .map((l) => l.replace(/^err:\s*/, '').replace(/^failed to compile -: /, ''))
        .filter((l) => l.trim() && !l.startsWith('success:'))
        .join('\n');
      done({ ok: false, error: msg || (signal ? `d2 killed (${signal})` : `d2 exited ${code}`) });
    });
    child.stdin.on('error', () => {}); // EPIPE when d2 is missing/crashes — reported via close
    child.stdin.end(source);
  });
}

export async function readManifest() {
  try {
    return JSON.parse(await readFile(MANIFEST, 'utf8'));
  } catch {
    return [];
  }
}

async function writeManifest(entries) {
  entries.sort((a, b) => a.project.localeCompare(b.project) || a.name.localeCompare(b.name));
  await mkdir(dirname(MANIFEST), { recursive: true });
  await writeFile(MANIFEST, `${JSON.stringify(entries, null, 2)}\n`);
}

/** Every well-formed source under diagrams/, as {project, name, path}. */
export async function listSources() {
  const out = [];
  let projects = [];
  try {
    projects = await readdir(SRC_DIR, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const d of projects) {
    if (!d.isDirectory()) continue;
    for (const f of await readdir(join(SRC_DIR, d.name))) {
      const abs = join(SRC_DIR, d.name, f);
      const id = parseSourcePath(abs);
      if (id) out.push({ ...id, path: abs });
    }
  }
  return out;
}

// Serialize manifest read-modify-write: the watcher can fire for several files at once.
let chain = Promise.resolve();
const serial = (fn) => {
  const run = chain.then(fn, fn);
  chain = run.catch(() => {});
  return run;
};

/**
 * Render one source and upsert it into the manifest. On a render error the last good SVG and
 * manifest entry are KEPT (so a typo never blanks the published diagram) and the error returned.
 */
export function renderSource(project, name) {
  return serial(async () => {
    const source = await readFile(sourcePath(project, name), 'utf8');
    if (!knownProjects().has(project)) {
      return {
        project,
        name,
        ok: false,
        error: `unknown project "${project}" (not in data/projects.json)`
      };
    }
    const res = await renderD2(source);
    if (!res.ok) return { project, name, ok: false, error: res.error };
    const out = svgPath(project, name);
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, res.svg);
    const entry = {
      project,
      name,
      ...parseMeta(source, name),
      sourceSha: sha256(source),
      svgSha: sha256(res.svg)
    };
    const entries = (await readManifest()).filter(
      (e) => !(e.project === project && e.name === name)
    );
    entries.push(entry);
    await writeManifest(entries);
    return { ...entry, ok: true };
  });
}

/** Drop a deleted source's SVG + manifest entry. */
export function removeSource(project, name) {
  return serial(async () => {
    await rm(svgPath(project, name), { force: true });
    const entries = await readManifest();
    await writeManifest(entries.filter((e) => !(e.project === project && e.name === name)));
  });
}

/** Sources whose sha256 doesn't match the manifest (or that have no entry / no SVG). */
export async function staleSources() {
  const byId = new Map((await readManifest()).map((e) => [`${e.project}/${e.name}`, e]));
  const stale = [];
  for (const s of await listSources()) {
    const e = byId.get(`${s.project}/${s.name}`);
    const sha = sha256(await readFile(s.path, 'utf8'));
    if (!e || e.sourceSha !== sha || !existsSync(svgPath(s.project, s.name))) stale.push(s);
  }
  return stale;
}

/** Manifest entries whose source file is gone. */
export async function orphanEntries() {
  const have = new Set((await listSources()).map((s) => `${s.project}/${s.name}`));
  return (await readManifest()).filter((e) => !have.has(`${e.project}/${e.name}`));
}

// ── CLI ──────────────────────────────────────────────────────────────────────────────────────
//   pnpm diagrams           render stale sources, prune orphans
//   pnpm diagrams --all     re-render everything
//   pnpm diagrams --check   exit 1 if anything is stale/orphaned (no d2 needed)
async function main(argv) {
  const check = argv.includes('--check');
  const all = argv.includes('--all');
  const stale = all ? await listSources() : await staleSources();
  const orphans = await orphanEntries();
  if (check) {
    for (const s of stale) console.error(`stale: diagrams/${s.project}/${s.name}.d2`);
    for (const o of orphans) console.error(`orphan: ${o.project}/${o.name} (source deleted)`);
    if (stale.length || orphans.length) {
      console.error('run `pnpm diagrams` and commit data/diagrams*');
      process.exit(1);
    }
    console.log('diagrams: up to date');
    return;
  }
  let failed = 0;
  for (const s of stale) {
    const r = await renderSource(s.project, s.name);
    if (r.ok) console.log(`rendered ${s.project}/${s.name}`);
    else {
      failed++;
      console.error(`FAILED ${s.project}/${s.name}:\n  ${r.error.replaceAll('\n', '\n  ')}`);
    }
  }
  for (const o of orphans) {
    await removeSource(o.project, o.name);
    console.log(`pruned ${o.project}/${o.name}`);
  }
  if (!stale.length && !orphans.length) console.log('diagrams: up to date');
  if (failed) process.exit(1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main(process.argv.slice(2));
}

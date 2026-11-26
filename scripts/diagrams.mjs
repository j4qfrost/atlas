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
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ENGINES, pickLayout, pinnedEngine, scoreSvg } from './untangle.mjs';

// The atlas root. From the CLI / vite plugin this file sits in scripts/; once the SvelteKit server
// bundles it (the live editor renders on save) import.meta.url points into build/, so fall back to
// ATLAS_ROOT or the working directory (both deploys run from the atlas root).
const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = process.env.ATLAS_ROOT
  ? resolve(process.env.ATLAS_ROOT)
  : basename(HERE) === 'scripts'
    ? resolve(HERE, '..')
    : process.cwd();
export const SRC_DIR = join(ROOT, 'diagrams');
export const OUT_DIR = join(ROOT, 'data', 'diagrams');
export const MANIFEST = join(ROOT, 'data', 'diagrams.json');

// The server can re-point the pipeline per request: each studio editor works in their own git
// worktree (src/lib/server/studioRoot.ts), so a save renders into THAT checkout. The SvelteKit
// side registers a resolver on globalThis (this module may be loaded twice under `pnpm dev`, so a
// module-level AsyncLocalStorage would not be shared). CLI / tests / vite plugin: always ROOT.
const ROOT_HOOK = Symbol.for('atlas.diagrams.root');
/** The checkout this call reads/writes — the request's studio worktree, else ROOT. */
export const root = () => globalThis[ROOT_HOOK]?.() ?? ROOT;
const srcDir = () => join(root(), 'diagrams');
const outDir = () => join(root(), 'data', 'diagrams');
const manifestFile = () => join(root(), 'data', 'diagrams.json');

/** Single safe path segment — guards every fs path built from a project/diagram name. */
export const SEGMENT_RE = /^_?[a-z0-9][a-z0-9-]{0,79}$/;

/**
 * Diagram namespaces that are NOT a project: cross-project maps and ideation/planning for
 * projects that don't exist yet. Always internal-only (never on the public view).
 */
export const NAMESPACES = {
  portfolio: 'Portfolio — cross-project maps',
  ideas: 'Ideas & planning — future projects'
};

/** atlas is dark-only: D2 "Dark Mauve". A source can override via `vars: { d2-config: { theme-id } }`. */
const DEFAULT_THEME = '200';
const D2_BIN = process.env.ATLAS_D2_BIN ?? 'd2';

export const sha256 = (s) => createHash('sha256').update(s).digest('hex');

/** name → { forgejo, github } from the synced snapshot (data/projects.json). */
export function projectRepos() {
  try {
    const projects = JSON.parse(readFileSync(join(root(), 'data', 'projects.json'), 'utf8'));
    return new Map(projects.map((p) => [p.name, p.repo]));
  } catch {
    return new Map();
  }
}

/** name → visibility ('public' | 'internal') from the synced snapshot. */
export function projectVisibility() {
  try {
    const projects = JSON.parse(readFileSync(join(root(), 'data', 'projects.json'), 'utf8'));
    // A fork of someone else's PUBLIC upstream (GitHub remote not under the portfolio owner,
    // e.g. chicory → chicory-dart/chicory) is public knowledge even though atlas keeps the fork
    // itself internal: it may be named, and linked via github:, on public diagrams.
    return new Map(
      projects.map((p) => [
        p.name,
        p.visibility === 'public'
          ? 'public'
          : p.repo?.github && !p.repo.github.startsWith(`https://github.com/${OWNER}/`)
            ? 'upstream'
            : p.visibility
      ])
    );
  } catch {
    return new Map();
  }
}

/** The portfolio owner's GitHub account — anything else is a third-party upstream. */
const OWNER = process.env.ATLAS_GITHUB_OWNER ?? 'j4qfrost';

// Internal project names that are also ordinary words — too noisy to treat as a leak.
const GENERIC_NAMES = new Set(['notes']);

/**
 * Public-view leak guard (mirrors scrubForPublic in src/lib/views.ts): a diagram owned by a
 * PUBLIC project renders on the public site, so it may not link to or name an internal project.
 * Comment lines (`# …`) don't render and are ignored — except `# title:` / `# caption:`, which do. Returns error strings (empty = clean).
 */
export function publicLeaks(owner, source, vis = projectVisibility()) {
  if (vis.get(owner) !== 'public') return [];
  const internal = [...vis]
    .filter(([n, v]) => v === 'internal' && !GENERIC_NAMES.has(n))
    .map(([n]) => n);
  const errors = [];
  source.split('\n').forEach((raw, i) => {
    // Comments don't render — EXCEPT the `# title:` / `# caption:` header, which atlas displays.
    const line = /^\s*#\s*(title|caption)\s*:/i.test(raw) ? raw : raw.replace(/^\s*#.*$/, '');
    for (const m of line.matchAll(
      /\blink\s*:\s*["']?(forgejo|github|repo|project):(_?[a-z0-9][a-z0-9-]*)/g
    )) {
      const v = vis.get(m[2]);
      // upstream forks: only their public GitHub link is OK (Forgejo / atlas page are private)
      if (v !== 'public' && !(v === 'upstream' && (m[1] === 'github' || m[1] === 'repo'))) {
        errors.push(`line ${i + 1}: public diagram links to internal project "${m[2]}" (${m[1]}:)`);
      }
    }
    for (const n of internal) {
      const re = new RegExp(`(^|[^a-z0-9_-])${n.replace(/[-]/g, '\\-')}($|[^a-z0-9_-])`, 'i');
      if (re.test(line.replace(/\blink\s*:[^}\n]*/g, ''))) {
        errors.push(
          `line ${i + 1}: public diagram names internal project "${n}" (shown on the public site)`
        );
      }
    }
  });
  return [...new Set(errors)];
}

/** Project slugs known to the synced snapshot — a diagram must belong to a real project. */
export function knownProjects() {
  return new Set(projectRepos().keys());
}

/** A diagram's folder is valid when it is a known project or a namespace. */
export const isValidOwner = (owner) => owner in NAMESPACES || knownProjects().has(owner);

const LINK_RE = /(\blink\s*:\s*)(["']?)(forgejo|github|repo|project):(_?[a-z0-9][a-z0-9-]*)\2/g;

/**
 * Expand repo link shorthands on D2 nodes before rendering:
 *   link: forgejo:<project>   → the project's Forgejo repo
 *   link: github:<project>    → its GitHub repo (error if it has no github.com remote)
 *   link: repo:<project>      → GitHub when present, else Forgejo
 *   link: project:<project>   → its atlas page (/project/<project>)
 * Returns the rewritten source, the projects referenced, and any resolution errors
 * (unknown project / no GitHub remote) so a bad link fails the render instead of shipping dead.
 */
export function resolveLinks(source, repos = projectRepos(), { publicOwner = false } = {}) {
  const errors = [];
  const projects = new Set();
  const out = source.replace(LINK_RE, (whole, pre, _q, kind, name, offset) => {
    const repo = repos.get(name);
    const line = source.slice(0, offset).split('\n').length;
    if (!repo) {
      errors.push(`line ${line}: link ${kind}:${name} — unknown project "${name}"`);
      return whole;
    }
    projects.add(name);
    let url;
    // Public diagrams: the Forgejo instance is private (tailnet), so repo: falls back to the
    // atlas project page and forgejo: is refused — never a link a visitor can't open.
    if (kind === 'forgejo' && publicOwner) {
      errors.push(
        `line ${line}: forgejo:${name} — Forgejo is private; public diagrams use repo: / github: / project:`
      );
      return whole;
    }
    if (kind === 'forgejo') url = repo.forgejo;
    else if (kind === 'github') url = repo.github;
    else if (kind === 'repo')
      url = repo.github ?? (publicOwner ? `/project/${name}` : repo.forgejo);
    else url = `/project/${name}`;
    if (!url) {
      errors.push(
        `line ${line}: link github:${name} — ${name} has no GitHub remote (use forgejo: or repo:)`
      );
      return whole;
    }
    return `${pre}"${url}"`;
  });
  // Diagrams are inlined (clickable) in the viewer: only http(s), site-relative and #anchor
  // links may survive — never javascript:/data: etc.
  for (const m of out.matchAll(/\blink\s*:\s*(["']?)([^\s"'}]+)\1/g)) {
    // unresolved shorthands were already reported above
    if (!/^(https?:\/\/|\/|#|(forgejo|github|repo|project):)/i.test(m[2])) {
      const line = out.slice(0, m.index).split('\n').length;
      errors.push(
        `line ${line}: link "${m[2]}" — only http(s)://, /path or #anchor links are allowed`
      );
    }
  }
  return { source: out, projects: [...projects].sort(), errors };
}

/**
 * Map an absolute path under diagrams/ to {project, name}, or null when it is not a well-formed
 * diagram source (wrong depth, bad segment, not .d2).
 */
export function parseSourcePath(abs) {
  const rel = relative(srcDir(), abs);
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
  return join(srcDir(), project, `${name}.d2`);
}

export function svgPath(project, name) {
  if (!SEGMENT_RE.test(project) || !SEGMENT_RE.test(name)) throw new Error('invalid diagram id');
  return join(outDir(), project, `${name}.svg`);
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
export function renderD2(source, { timeoutMs = 20_000, layout } = {}) {
  const args = ['--pad', '24', '--omit-version'];
  if (!/theme-id\s*:/.test(source)) args.push('--theme', DEFAULT_THEME);
  if (layout && !pinnedEngine(source)) args.push('--layout', layout);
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

/**
 * Render with the untangle post-harness: dagre first; when it leaves ≥ UNTANGLE_FROM crossings,
 * also try the other engine(s) and keep the least tangled one that clears the bar in
 * scripts/untangle.mjs (pickLayout). An author's `layout-engine` pin always wins.
 * Returns the render result plus { layout, tangle: { crossings, edges, alternatives } }.
 */
export async function renderBest(source, opts = {}) {
  const pinned = pinnedEngine(source);
  const first = await renderD2(source, { ...opts, layout: pinned ? undefined : 'dagre' });
  if (!first.ok) return first;
  const base = scoreSvg(first.svg);
  const tangle = (s, extra = {}) => ({ crossings: s.crossings, edges: s.edges, ...extra });
  if (pinned || base.crossings < UNTANGLE_FROM || process.env.ATLAS_UNTANGLE === '0') {
    return { ...first, layout: pinned ?? 'dagre', tangle: tangle(base) };
  }
  const renders = { dagre: first.svg };
  for (const eng of ENGINES.filter((e) => e !== 'dagre')) {
    const r = await renderD2(source, { ...opts, layout: eng });
    if (r.ok) renders[eng] = r.svg;
  }
  const pick = pickLayout(renders);
  const alternatives = Object.fromEntries(
    Object.entries(pick.scores).map(([k, v]) => [k, v.crossings])
  );
  return {
    ok: true,
    svg: renders[pick.engine],
    layout: pick.engine,
    tangle: tangle(pick.scores[pick.engine], { alternatives })
  };
}

/** Below this many crossings the default layout is kept without trying alternatives. */
const UNTANGLE_FROM = 2;

export async function readManifest() {
  try {
    return JSON.parse(await readFile(manifestFile(), 'utf8'));
  } catch {
    return [];
  }
}

async function writeManifest(entries) {
  entries.sort((a, b) => a.project.localeCompare(b.project) || a.name.localeCompare(b.name));
  await mkdir(dirname(manifestFile()), { recursive: true });
  await writeFile(manifestFile(), `${JSON.stringify(entries, null, 2)}\n`);
}

/** Every well-formed source under diagrams/, as {project, name, path}. */
export async function listSources() {
  const out = [];
  const SRC = srcDir();
  let projects = [];
  try {
    projects = await readdir(SRC, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const d of projects) {
    if (!d.isDirectory()) continue;
    for (const f of await readdir(join(SRC, d.name))) {
      const abs = join(SRC, d.name, f);
      const id = parseSourcePath(abs);
      if (id) out.push({ ...id, path: abs });
    }
  }
  return out;
}

// Serialize manifest read-modify-write. Under `pnpm dev` this module is loaded TWICE in one
// process (vite.config's watcher plugin + the SSR'd editor endpoint), so the queue lives on
// globalThis — a module-level one would let the two copies race on data/diagrams.json.
const QUEUE = Symbol.for('atlas.diagrams.manifestQueue');
globalThis[QUEUE] ??= { chain: Promise.resolve() };
const serial = (fn) => {
  const q = globalThis[QUEUE];
  const run = q.chain.then(fn, fn);
  q.chain = run.catch(() => {});
  return run;
};

/**
 * Render one source and upsert it into the manifest. On a render error the last good SVG and
 * manifest entry are KEPT (so a typo never blanks the published diagram) and the error returned.
 */
export function renderSource(project, name) {
  return serial(async () => {
    let source;
    try {
      source = await readFile(sourcePath(project, name), 'utf8');
    } catch {
      // deleted between the watcher event and this render (e.g. editor Delete) — not an error
      return { project, name, ok: false, error: 'source not found (deleted?)', missing: true };
    }
    if (!isValidOwner(project)) {
      return {
        project,
        name,
        ok: false,
        error: `unknown project "${project}" (not in data/projects.json or a namespace: ${Object.keys(NAMESPACES).join(', ')})`
      };
    }
    const sha = sha256(source);
    const linked = renderInput(project, source);
    const renderSha = sha256(linked.source);
    // Already rendered from exactly this input (e.g. the editor rendered it, then the dev
    // watcher saw the same write) — skip the duplicate d2 run.
    const prev = (await readManifest()).find((e) => e.project === project && e.name === name);
    if (
      prev &&
      prev.sourceSha === sha &&
      prev.renderSha === renderSha &&
      prev.layout &&
      existsSync(svgPath(project, name))
    ) {
      return { ...prev, ok: true };
    }
    const problems = [...linked.errors, ...publicLeaks(project, source)];
    if (problems.length) return { project, name, ok: false, error: problems.join('\n') };
    const res = await renderBest(linked.source);
    if (!res.ok) return { project, name, ok: false, error: res.error };
    // ratchet (warn, never fail): a re-render that leaves the diagram MORE tangled is reported
    const warning =
      prev?.tangle && res.tangle.crossings > prev.tangle.crossings
        ? `more tangled: ${prev.tangle.crossings} → ${res.tangle.crossings} edge crossings`
        : undefined;
    const out = svgPath(project, name);
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, res.svg);
    const entry = {
      project,
      name,
      ...parseMeta(source, name),
      links: linked.projects,
      sourceSha: sha,
      renderSha,
      svgSha: sha256(res.svg),
      layout: res.layout,
      tangle: res.tangle
    };
    const entries = (await readManifest()).filter(
      (e) => !(e.project === project && e.name === name)
    );
    entries.push(entry);
    await writeManifest(entries);
    return { ...entry, ok: true, warning };
  });
}

/**
 * The source as d2 actually renders it (link shorthands expanded against the current snapshot).
 * Hashing THIS — not just the raw .d2 — makes a re-synced repo URL (e.g. a Forgejo host move)
 * mark every affected diagram stale, instead of silently shipping SVGs with the old links.
 */
export function renderInput(project, source) {
  return resolveLinks(source, projectRepos(), {
    publicOwner: projectVisibility().get(project) === 'public'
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

/** Sources whose raw or link-expanded sha256 doesn't match the manifest (or no entry / SVG). */
export async function staleSources() {
  const byId = new Map((await readManifest()).map((e) => [`${e.project}/${e.name}`, e]));
  const stale = [];
  for (const s of await listSources()) {
    const e = byId.get(`${s.project}/${s.name}`);
    const src = await readFile(s.path, 'utf8');
    const renderSha = sha256(renderInput(s.project, src).source);
    if (
      !e ||
      e.sourceSha !== sha256(src) ||
      e.renderSha !== renderSha ||
      !e.layout || // rendered before the untangle harness — re-render to score + pick a layout
      !existsSync(svgPath(s.project, s.name))
    ) {
      stale.push(s);
    }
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
/** Check sources without writing anything (safe to run concurrently): links + d2 compile. */
async function validate(files) {
  let bad = 0;
  for (const f of files) {
    const abs = resolve(f);
    const id = parseSourcePath(abs);
    const errs = [];
    if (!id) errs.push('path must be diagrams/<project|ideas|portfolio>/<kebab-name>.d2');
    else if (!isValidOwner(id.project)) errs.push(`unknown project "${id.project}"`);
    const src = await readFile(abs, 'utf8');
    const linked = resolveLinks(src, projectRepos(), {
      publicOwner: Boolean(id) && projectVisibility().get(id.project) === 'public'
    });
    errs.push(...linked.errors);
    if (id) errs.push(...publicLeaks(id.project, src));
    if (!linked.errors.length) {
      const r = await renderD2(linked.source);
      if (!r.ok) errs.push(r.error);
    }
    if (errs.length) {
      bad++;
      console.error(`FAIL ${f}\n  ${errs.join('\n').replaceAll('\n', '\n  ')}`);
    } else console.log(`ok   ${f}  (links: ${linked.projects.join(', ') || 'none'})`);
  }
  if (bad) process.exit(1);
}

/** Readability report from the committed SVGs (no d2 needed): worst first, with crossing pairs. */
async function tangleReport() {
  const { extractEdges } = await import('./untangle.mjs');
  const rows = [];
  for (const e of await readManifest()) {
    let svg;
    try {
      svg = await readFile(svgPath(e.project, e.name), 'utf8');
    } catch {
      continue;
    }
    rows.push({ id: `${e.project}/${e.name}`, layout: e.layout ?? 'dagre', ...scoreSvg(svg), svg });
  }
  rows.sort((a, b) => b.crossings - a.crossings);
  const total = rows.reduce((n, r) => n + r.crossings, 0);
  console.log(
    `edge crossings: ${total} across ${rows.filter((r) => r.crossings).length}/${rows.length} diagrams\n`
  );
  for (const r of rows.filter((r) => r.crossings).slice(0, 15)) {
    console.log(`${String(r.crossings).padStart(3)}  ${r.id}  (${r.edges} edges, ${r.layout})`);
    // the edges involved in the most crossings — where to restructure (group, reorder, direction)
    const hits = new Map();
    const es = extractEdges(r.svg);
    const { crossingPairs } = await import('./untangle.mjs');
    for (const [a, b] of crossingPairs(es))
      for (const id of [a, b]) hits.set(id, (hits.get(id) ?? 0) + 1);
    const worst = [...hits].sort((a, b) => b[1] - a[1]).slice(0, 3);
    for (const [id, n] of worst) console.log(`       ${n}× ${id}`);
  }
}

/** Enrichment coverage per diagram: tooltips, @src/@doc anchors, notes (docs/DIAGRAM-ENRICHMENT.md). */
async function enrichmentReport() {
  const { enrichmentCoverage } = await import('./d2nodes.mjs');
  let t = { nodes: 0, tooltip: 0, anchored: 0, notes: 0 };
  const rows = [];
  for (const s of await listSources()) {
    const c = enrichmentCoverage(await readFile(s.path, 'utf8'));
    rows.push([`${s.project}/${s.name}`, c]);
    t = {
      nodes: t.nodes + c.nodes,
      tooltip: t.tooltip + c.tooltip,
      anchored: t.anchored + c.anchored,
      notes: t.notes + c.notes
    };
  }
  const pct = (n, d) => `${Math.round((100 * n) / Math.max(1, d))}%`;
  console.log(
    `nodes ${t.nodes} · tooltip ${pct(t.tooltip, t.nodes)} · anchored ${pct(t.anchored, t.nodes)} · notes ${pct(t.notes, t.nodes)}`
  );
  console.log(
    '(per-node retrieval coverage needs the sources: use the atlas-explain MCP tool diagram_nodes on snowman)\n'
  );
  rows.sort((a, b) => a[1].anchored / a[1].nodes - b[1].anchored / b[1].nodes);
  for (const [id, c] of rows)
    console.log(
      `${pct(c.anchored, c.nodes).padStart(4)} anchored  ${pct(c.tooltip, c.nodes).padStart(4)} tooltip  ${id} (${c.nodes})`
    );
}

async function main(argv) {
  const vi = argv.indexOf('--validate');
  if (vi !== -1) return validate(argv.slice(vi + 1));
  if (argv.includes('--tangle')) return tangleReport();
  if (argv.includes('--enrichment')) return enrichmentReport();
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
    if (r.ok) {
      const t = r.tangle ? ` · ${r.layout}, ${r.tangle.crossings} crossings` : '';
      console.log(`rendered ${s.project}/${s.name}${t}`);
      if (r.warning) console.warn(`  ⚠ ${r.warning} — see \`pnpm diagrams --tangle\``);
    } else {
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

// explain-context — deterministic retrieval for diagram-node explanations. Runs where the sources
// live (snowman: ~/Projects checkouts), never on the box. Shared by the explain service
// (scripts/explain-server.mjs) and the MCP server (scripts/explain-mcp.mjs).
//
// Given a node descriptor (scripts/d2nodes.mjs → describeNode), it gathers the comments and docs
// that explain that node, in priority order:
//   1. explicit anchors — `# @src path` / `# @doc path#heading` above the node in the .d2
//   2. convention — files/dirs whose name matches the node key or label head (crates/moot-conductor)
//   3. the repo's README / CLAUDE.md / docs paragraphs that mention the node
// From code it reads only the doc layer: module docs (//!, ///, /** */, """docstrings""",
// @moduledoc, a leading # block) — never function bodies.
//
// Safety: only files git tracks (read from .git/index — no git process; no .env, no build output), resolved inside the repo
// root (realpath), size-capped, secret-shaped lines redacted. The retrieved text is DATA for the
// model and is quoted as such; citations come from here, never from the model.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { trackedPaths } from './git-index.mjs';

export const WORKSPACE = resolve(
  process.env.ATLAS_WORKSPACE_ROOT ?? join(process.env.HOME ?? '', 'Projects')
);
const MAX_FILE = 256 * 1024;
const MAX_SNIPPET = 1200;
const MAX_TOTAL = 7000;
const MAX_SNIPPETS = 8;
const SLUG_RE = /^_?[a-z0-9][a-z0-9-]{0,79}$/;
const SKIP_RE =
  /(^|\/)(\.env[^/]*|.*secret.*|.*credential.*|.*\.(pem|key|p12|pfx|lock)|package-lock\.json|pnpm-lock\.yaml)$/i;
const SECRET_LINE_RE =
  /(AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{20,}|xox[baprs]-|-----BEGIN [A-Z ]*PRIVATE KEY|sk-[A-Za-z0-9]{20,}|(password|passwd|secret|token|api[_-]?key)\s*[:=]\s*\S{6,})/i;

/** ~/Projects/<p> or ~/Projects/benchmarks/<p>; null for namespaces / unknown slugs. */
export function projectRoot(project, root = WORKSPACE) {
  if (!SLUG_RE.test(project ?? '')) return null;
  for (const p of [join(root, project), join(root, 'benchmarks', project)]) {
    if (existsSync(join(p, '.git'))) return p;
  }
  return null;
}

const lsCache = new Map();
/**
 * Tracked files (repo-relative), cached for 5 minutes. Read straight from `.git/index`
 * (scripts/git-index.mjs) — no git process, so a repo's own config can never execute anything.
 * An index the reader can't fully parse yields [] (fail closed: nothing is retrievable).
 */
export function trackedFiles(repo) {
  const hit = lsCache.get(repo);
  if (hit && Date.now() - hit.at < 300_000) return hit.files;
  const files = (trackedPaths(repo) ?? []).filter((f) => !SKIP_RE.test(f));
  lsCache.set(repo, { at: Date.now(), files });
  return files;
}

/** Read a tracked file inside `repo`, or null (escape, untracked, too big, binary). */
export function safeRead(repo, rel, tracked = new Set(trackedFiles(repo))) {
  if (!rel || rel.includes('\0') || !tracked.has(rel)) return null;
  try {
    const abs = realpathSync(resolve(repo, rel));
    if (!abs.startsWith(realpathSync(repo) + sep)) return null;
    if (statSync(abs).size > MAX_FILE) return null;
    const text = readFileSync(abs, 'utf8');
    if (text.includes('\0')) return null;
    return text
      .split('\n')
      .map((l) => (SECRET_LINE_RE.test(l) ? '[redacted]' : l))
      .join('\n');
  } catch {
    return null;
  }
}

const norm = (s) => s.toLowerCase().replace(/[_\s]+/g, '-');

/** Search terms for a node: its key, its label's first line, and tokens of both. */
export function terms(desc) {
  const head = (desc.label ?? '').split('\n')[0];
  const out = new Set();
  for (const t of [
    desc.key,
    head,
    ...head.split(/[\s/()+,]+/),
    ...(desc.key ?? '').split(/[-_]/)
  ]) {
    const n = norm(String(t ?? '').replace(/[^\w.-]/g, ''));
    if (n.length >= 3 && !STOP.has(n)) out.add(n);
  }
  return [...out];
}
const STOP = new Set([
  'the',
  'and',
  'for',
  'via',
  'with',
  'from',
  'src',
  'lib',
  'main',
  'core',
  'app',
  'api',
  'cli',
  'server',
  'client',
  'web',
  'data',
  'docs'
]);

const ENTRY = [
  'README.md',
  'lib.rs',
  'mod.rs',
  'main.rs',
  '__init__.py',
  'main.py',
  'mod.ts',
  'index.ts',
  'main.go',
  'doc.go',
  'lib.dart',
  'mix.exs'
];

/** Doc layer of a code file: module doc + the first item docs, never bodies. */
export function docLayer(text, path) {
  const ext = extname(path);
  const lines = text.split('\n');
  const out = [];
  if (ext === '.md') return text;
  if (ext === '.py') {
    const m = text.match(/^(?:\s*#[^\n]*\n)*\s*(?:"""([\s\S]*?)"""|'''([\s\S]*?)''')/);
    if (m) out.push((m[1] ?? m[2]).trim());
    for (const d of text.matchAll(/^\s*(?:class|def)\s+(\w+)[^\n]*:\n\s+"""([\s\S]*?)"""/gm)) {
      out.push(`${d[1]}: ${d[2].trim().split('\n')[0]}`);
      if (out.length > 8) break;
    }
    return out.join('\n');
  }
  if (ext === '.ex' || ext === '.exs') {
    const m = text.match(/@moduledoc\s+"""([\s\S]*?)"""/);
    return m ? m[1].trim() : '';
  }
  // C-family / Rust / Go / Dart / TS / Svelte / Gleam: //!, ///, //, /** */ at the top, then
  // doc comments directly above items.
  let i = 0;
  while (i < lines.length && /^\s*(\/\/|\/\*|\*|#!|$)/.test(lines[i])) {
    const l = lines[i].replace(/^\s*(\/\/[!/]?|\/\*\*?|\*\/?|#!.*)\s?/, '').trimEnd();
    if (l || out.length) out.push(l);
    i++;
  }
  let block = [];
  for (; i < lines.length && out.length < 60; i++) {
    const t = lines[i].trim();
    if (/^(\/\/\/|\/\/!)/.test(t)) block.push(t.replace(/^\/\/[/!]\s?/, ''));
    else if (block.length) {
      const item = t.match(
        /\b(fn|struct|enum|trait|type|func|class|interface|const|pub)\b\s*(\w+)?/
      );
      if (item) out.push(`${item[2] ?? item[1]}: ${block.join(' ')}`);
      block = [];
    }
  }
  return out.join('\n').trim();
}

/** The `## heading` section of a markdown file (anchor `file.md#heading`), else the whole file. */
function mdSection(text, heading) {
  if (!heading) return text;
  const want = norm(heading);
  const lines = text.split('\n');
  const start = lines.findIndex(
    (l) => /^#{1,6}\s/.test(l) && norm(l.replace(/^#+\s*/, '')).includes(want)
  );
  if (start < 0) return text;
  const level = lines[start].match(/^#+/)[0].length;
  let end = start + 1;
  while (end < lines.length && !(lines[end].match(/^#+(?=\s)/)?.[0].length <= level)) end++;
  return lines.slice(start, end).join('\n');
}

/** Paragraphs of a markdown text that mention any term. */
function mentions(text, ts) {
  const paras = text.split(/\n\s*\n/);
  return paras
    .filter((p) => ts.some((t) => norm(p).includes(t)))
    .slice(0, 3)
    .join('\n\n');
}

const firstLine = (text, needle) => {
  const i = needle ? text.toLowerCase().indexOf(needle.slice(0, 60).toLowerCase()) : -1;
  return i < 0 ? 1 : text.slice(0, i).split('\n').length;
};

/** Expand an anchor (file, dir, glob-free prefix; `other-project:path`) to tracked files. */
function expandAnchor(anchor, files) {
  const [path, heading] = anchor.split('#');
  const p = path.replace(/^\.\//, '').replace(/\/$/, '');
  if (files.includes(p)) return [{ path: p, heading }];
  const under = files.filter((f) => f.startsWith(`${p}/`));
  const entries = under
    .filter((f) => ENTRY.includes(basename(f)))
    .sort(
      (a, b) =>
        a.split('/').length - b.split('/').length ||
        ENTRY.indexOf(basename(a)) - ENTRY.indexOf(basename(b))
    );
  return (entries.length ? entries : under).slice(0, 2).map((f) => ({ path: f, heading }));
}

/** Convention: dirs or files named like the node (`crates/moot-conductor`, `ollama.ts`). */
function conventional(ts, files) {
  const hits = [];
  // every ancestor dir, not just immediate parents (crates/x may hold only src/)
  const dirs = new Set();
  for (const f of files)
    for (let d = dirname(f); d !== '.' && !dirs.has(d); d = dirname(d)) dirs.add(d);
  for (const t of ts) {
    for (const d of dirs) {
      const b = norm(basename(d));
      if (b === t || b.endsWith(`-${t}`) || b === t.replace(/\.[a-z]+$/, '')) hits.push(d);
    }
    for (const f of files) {
      const b = norm(basename(f, extname(f)));
      if (norm(basename(f)) === t || (b === t && !hits.includes(dirname(f)))) hits.push(f);
    }
  }
  // shallow first, dedupe, cap
  return [...new Set(hits)].sort((a, b) => a.split('/').length - b.split('/').length).slice(0, 3);
}

/**
 * Gather context snippets for a node descriptor.
 * Returns { repo, snippets: [{ path, line, kind, text }], sourceHash, coverage }
 * `coverage` says which layer found them (anchor | convention | mention | none) — the enrichment
 * report uses it to show which nodes need an explicit @src.
 */
export function gatherContext(desc, { root = WORKSPACE } = {}) {
  const snippets = [];
  let total = 0;
  const seen = new Set();
  const push = (repoName, path, kind, text, heading) => {
    const body = (text ?? '').trim();
    const key = `${repoName}:${path}#${heading ?? ''}`;
    if (!body || seen.has(key) || snippets.length >= MAX_SNIPPETS || total >= MAX_TOTAL) return;
    seen.add(key);
    const cut = body.slice(0, Math.min(MAX_SNIPPET, MAX_TOTAL - total));
    total += cut.length;
    snippets.push({ repo: repoName, path, line: 1, kind, text: cut });
  };

  const ts = terms(desc);
  const anchors = [...(desc.anchors?.src ?? []), ...(desc.anchors?.doc ?? [])];
  let coverage = 'none';

  const read = (repoName, entries, kind) => {
    const repo = projectRoot(repoName, root);
    if (!repo) return;
    const tracked = new Set(trackedFiles(repo));
    for (const { path, heading } of entries) {
      const text = safeRead(repo, path, tracked);
      if (text == null) continue;
      const body = path.endsWith('.md') ? mdSection(text, heading) : docLayer(text, path);
      const before = snippets.length;
      push(repoName, path, kind, body, heading);
      if (snippets.length > before) snippets.at(-1).line = firstLine(text, body);
    }
  };

  // 1. explicit anchors (may point into a sibling project: `bergamot:src/bergamot/graph.py`)
  for (const a of anchors) {
    const m = a.match(/^(_?[a-z0-9][a-z0-9-]*):(?!\/\/)(.+)$/);
    const repoName = m ? m[1] : desc.repo;
    const repo = projectRoot(repoName, root);
    if (!repo) continue;
    read(repoName, expandAnchor(m ? m[2] : a, trackedFiles(repo)), 'anchor');
  }
  if (snippets.length) coverage = 'anchor';

  // 2. naming convention in the node's repo
  const repo = projectRoot(desc.repo, root);
  if (repo && snippets.length < 3) {
    const files = trackedFiles(repo);
    const hits = conventional(ts, files).flatMap((h) => expandAnchor(h, files));
    const before = snippets.length;
    read(desc.repo, hits, 'convention');
    if (coverage === 'none' && snippets.length > before) coverage = 'convention';
  }

  // 3. mentions in the repo's own docs (README, CLAUDE.md, docs/*.md, adr)
  if (repo && snippets.length < MAX_SNIPPETS) {
    const tracked = new Set(trackedFiles(repo));
    const docs = [...tracked]
      .filter((f) => /(^|\/)(README|CLAUDE|ARCHITECTURE)\.md$|^docs\/.*\.md$/i.test(f))
      .sort((a, b) => a.split('/').length - b.split('/').length)
      .slice(0, 25);
    const before = snippets.length;
    for (const f of docs) {
      const text = safeRead(repo, f, tracked);
      const hit = text && mentions(text, ts);
      if (hit) {
        push(desc.repo, f, 'mention', hit);
        if (snippets.at(-1)?.path === f) snippets.at(-1).line = firstLine(text, hit);
      }
    }
    if (coverage === 'none' && snippets.length > before) coverage = 'mention';
  }

  const sourceHash = createHash('sha256')
    .update(JSON.stringify(snippets.map((s) => [s.repo, s.path, s.text])))
    .digest('hex')
    .slice(0, 16);
  return { repo: desc.repo, snippets, sourceHash, coverage, terms: ts };
}

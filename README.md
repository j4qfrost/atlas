# atlas

A portfolio platform that showcases, links, and relates every subproject under `~/Projects`.
It turns the existing workspace metadata (`project-tags.json`, `projects-tags.yml`, and the
`.project-index/` embeddings) into a browsable front door: faceted search, free-text **and**
semantic search, per-project related-works, the embedding-derived orchestration groups, repo
links, and live repo/CI status — with a clean per-service integration seam for everything else.

One codebase, two views:

- **internal** (default) — every project, on the tailnet (your personal command center).
- **public** — only originated, public-tagged projects (a curated showcase); set `ATLAS_VIEW=public`.

## Stack

SvelteKit 2 (Svelte 5) · `@sveltejs/adapter-node` · pnpm · Biome · vitest — mirrors `juniper/web`
and `mallow/web`. Single process; no separate backend.

## Quick start

```bash
pnpm install
pnpm sync          # snapshot ~/Projects metadata into data/
pnpm dev           # http://localhost:5800
```

Other commands: `pnpm test` · `pnpm check` · `pnpm lint` · `pnpm build` (then `node build/index.js`).

## Data pipeline

`pnpm sync` (`scripts/sync-metadata.mjs`) reads four sources from `ATLAS_WORKSPACE_ROOT`
(default `..`, i.e. `~/Projects`) and writes self-contained snapshots so the app never reaches
outside its own tree at request time:

| Source | Used for |
| --- | --- |
| `project-tags.json` | name, stack, kind, status, domains, substrates, blurb, related |
| `projects-tags.yml` | language, runtime, scope, ml_bound, at_protocol, **public** (visibility) |
| `.project-index/neighbors.json` | per-project related-works |
| `.project-index/groups.json` | orchestration groups |
| `.project-index/embeddings.json` | semantic-search vectors |

Output: `data/projects.json` (the render model, committed) + `data/embeddings.json`. Re-run
`pnpm sync` whenever the workspace metadata changes.

For how to read the **neighbour scores, cohesion, and semantic-search ranking** the UI shows,
see [`docs/INTERPRETING-SCORES.md`](docs/INTERPRETING-SCORES.md).

**Visibility** is computed by `computeVisibility` (`src/lib/merge.js`): a project is `public`
only if it is `scope: originated`, tagged `public: true`, not deprecated/archived, and not on the
confidential denylist — otherwise `internal` (safe default). Forks/mirrors are never public.

## Diagrams (D2)

Portfolio architecture diagrams written in [D2](https://d2lang.com), shown on each project page
and in the `/diagrams` gallery.

```
diagrams/<project>/<name>.d2        source (committed) — leading `# title:` / `# caption:` comments
  → pnpm diagrams                   d2 CLI → data/diagrams/<project>/<name>.svg + data/diagrams.json
```

- **Hot reload:** under `pnpm dev`, the `scripts/vite-plugin-d2.mjs` plugin watches `diagrams/`.
  Save a `.d2` file and it re-renders (~100ms) and swaps the image in place over HMR (no page
  reload). A syntax error overlays d2's `line:col` diagnostics on the last good render.
- **Live editor:** `/diagrams/<project>/<name>/edit` gives a source pane and a live preview, with
  autosave. It is **dev + internal only** and returns 404 on any build or public view. Start a new
  diagram from the `/diagrams` picker or a project's “+ new diagram” link.
- **No d2 in CI/Docker:** rendered SVGs are committed. `src/lib/diagrams.test.ts` hashes every
  source against the manifest, so editing a `.d2` file without re-rendering fails CI.
  `pnpm diagrams:check` runs the same check without needing d2.
- **Visibility:** a diagram is served only when its project is visible in the current view, so an
  internal project's diagram returns 404 on the public deploy.
- **Requires** the d2 CLI for rendering: `go install oss.terrastruct.com/d2@v0.7.2` (or set
  `ATLAS_D2_BIN`). The default theme is D2 Dark Mauve (200); override it per file with
  `vars: { d2-config: { theme-id: N } }`.
- Claude sessions have the `d2` MCP server (i2y/d2mcp) for drafting diagrams. Save its D2 output
  to `diagrams/<project>/<name>.d2` and the pipeline above takes over.

## Integrations (the "all services" seam)

Every adapter under `src/lib/server/integrations/` is server-only, reads its config from the
environment, and **degrades gracefully** — returns `null` (offline) instead of throwing, so a dead
service never breaks a page. See `.env.example` for config.

| Service | Module | Status |
| --- | --- | --- |
| Ollama (semantic search) | `ollama.ts` | ✅ v0.1 |
| Forgejo (repo status) | `forgejo.ts` | ✅ v0.1 |
| Woodpecker (CI status) | `woodpecker.ts` | ✅ v0.1 |
| Grafana/telemetry (build energy, via `dillweed`) | `grafana.ts` | ⬜ stub (v0.2) |
| Forge session-cost ledger | `ledger.ts` | ✅ session share cards + per-project cost |
| Tsuzuki (role-tailored resumes) | `tsuzuki.ts` | ✅ internal `/resumes` (proxied) |
| Supabase (pins/notes/analytics) | `supabase.ts` | ⬜ stub (v0.2) |

Adding a service = drop a module that exports a `Probe<T>` and wire it into a route.

## Resumes (internal)

`/resumes` is an **internal-only** page listing the role-tailored resumes generated by
[`tsuzuki`](../tsuzuki/) (master + data-engineer + ml-platform + role-c). atlas **proxies** the
bundle — `tsuzuki.ts` fetches the manifest from tsuzuki's HTTP server (`TSUZUKI_URL`, loopback) and
`/resumes/[pdf]` streams each PDF through with `application/pdf`; atlas never reads tsuzuki's disk.
Run the server with `dart run tool/serve_resumes.dart` in `tsuzuki` (binds `127.0.0.1:5802`). When
`TSUZUKI_URL` is unset the page shows an "offline (not configured)" state, so CI stays green
without a live server. See `tsuzuki/ATLAS-INTEGRATION.md` for the contract.

## Workspace (notes + trackers)

`/workspace` is an **internal-only** operational area (404s + nav-hidden in `ATLAS_VIEW=public`;
the only filesystem write surface in atlas, so it never runs publicly). It holds:

- **Notes** — flat markdown files under `ATLAS_WORKSPACE_DIR` (default `workspace/`, gitignored),
  created + edited in the browser (`src/lib/server/workspace.ts`; slug-validated, no traversal).
- **GoDaddy → Cloudflare migration tracker** (`/workspace/migration`) — reads the live
  `ATLAS_MIGRATION_DIR` (default `~/Projects/_ops-tracker`): `inventory.csv` rendered as a
  per-domain progress table over the four transfer milestones (EPP code / CF zone / transferred /
  add-ons cancelled), plus the runbook + pilot docs. Drive the migration by editing the source
  files in `_ops-tracker/`; the tracker reflects them on reload. Parsing is pure +
  unit-tested (`src/lib/migration.ts`).

## Password protection

The whole app sits behind HTTP Basic Auth (`src/hooks.server.ts`), enabled **only** when
`ATLAS_BASIC_PASSWORD` is set — local/tailnet use stays open, public deploys are gated. The check
is constant-time (`src/lib/server/auth.ts`). Set `ATLAS_BASIC_USER` (default `guest`) +
`ATLAS_BASIC_PASSWORD`, and friends enter those at the browser's login prompt.

## Session share cards (Discord / LinkedIn)

`/s/<session-id>` renders a curated, public-safe "accomplishment" card for one Claude Code
session from the forge ledger — the destination the forge Discord embeds (and LinkedIn pastes)
link to. It carries Open Graph + Twitter meta (`SocialHead.svelte`) plus a dynamically
rendered 1200×630 image at `/s/<id>/og.png` (satori → resvg), so the link unfurls into a
preview. The same OG treatment is on `/project/<name>` and `/`.

Safety: the route **self-gates to public projects** via `computeVisibility`, independent of
`ATLAS_VIEW` — an internal/confidential or unmappable session is a **404**. Cards show the
curated project blurb + session activity (tool calls, duration, theme, plan); **never** the
dollar cost or raw prompt text. `/s/*` and its OG image are **exempt from Basic Auth**
(`src/hooks.server.ts`) so crawlers can unfurl them even on a password-gated deploy.

Wiring: `ledger.ts` reads the forge ledger's read-only API (`FORGE_LEDGER_API`, default
`http://127.0.0.1:8086`) server-side; `merge.js:projectForRoot` maps a session's `project_root`
dir-slug to a project (encoding-agnostic, mirrors forge `share_links`). Set `PUBLIC_ATLAS_BASE`
to your public hostname so og:url / og:image are absolute. Full runbook (Cloudflare Tunnel +
systemd): **`deploy/DEPLOY-PUBLIC.md`**.

## Sharing publicly (Tailscale Funnel)

Run a password-gated, **public-view** instance and expose it to the internet via Tailscale Funnel
(local port stays on loopback; Funnel terminates public HTTPS):

```bash
pnpm build
ATLAS_VIEW=public ATLAS_BASIC_USER=guest ATLAS_BASIC_PASSWORD='your-shared-password' \
  PORT=5800 HOST=127.0.0.1 node build/index.js &
tailscale funnel --bg --https=10000 http://127.0.0.1:5800
# public link: https://snowman.example.ts.net:10000/
```

`ATLAS_VIEW=public` is critical for a shared link — it limits the showcase to originated, public
projects and excludes internal/confidential ones. Turn the link off with
`tailscale funnel --https=10000 off`.

## Serving on the tailnet

`adapter-node` honors `HOST`/`PORT`. Bind to loopback and front it with Tailscale Serve for
tailnet-only HTTPS (matches the snowman exposure posture in `~/Projects/INFRASTRUCTURE.md`):

```bash
PORT=5800 HOST=127.0.0.1 node build/index.js &
tailscale serve --bg --https=8449 http://127.0.0.1:5800
```

For the public view, run a second instance with `ATLAS_VIEW=public` (public hosting — Cloudflare /
static front — is architected via the filtered snapshot but deferred to v0.2).

## Tests & CI

vitest covers the pure logic (merge/visibility, facet filter, view shaping, cosine/text ranking,
integration fallback). `.woodpecker.yml` runs `check → lint → test → build` on the committed
snapshot. License: MIT. Security policy: `SECURITY.md`.

# atlas

A portfolio platform that showcases, links, and relates every subproject under `~/Projects`.
It turns the existing workspace metadata (`project-tags.json`, `projects-tags.yml`, and the
`.project-index/` embeddings) into a browsable front door: faceted search, free-text **and**
semantic search, per-project related-works, the embedding-derived orchestration groups, repo
links, and live repo/CI status — with a clean per-service integration seam for everything else.

**Live at https://atlas.legionofweird.dev.** One site, and what you see depends on who you are:

- **Signed out** — only originated, public projects (a curated showcase).
- **Signed in with Forgejo** — also every project whose repo your account can read
  ([`docs/ACCESS.md`](docs/ACCESS.md)).

Without OAuth configured (local `pnpm dev`), `ATLAS_VIEW=internal|public` picks the view instead;
the default is `internal`.

## Stack

SvelteKit 2 (Svelte 5) · `@sveltejs/adapter-node` · pnpm · Biome · vitest — Single process; no separate backend.

## Quick start

```bash
pnpm install
pnpm sync          # snapshot ~/Projects metadata into data/
pnpm dev           # http://localhost:5800
```

Other commands: `pnpm test` · `pnpm check` · `pnpm lint` · `pnpm build` (then `node build/index.js`).

## Code and data

This repo is the code plus a **sample dataset** (atlas, moot and one made-up private project). A real
portfolio's data stays in a separate private repo with the same layout:

```
data/projects.json  data/embeddings.json                       project records
data/instance.json  data/abac.json                             settings, agent-access policy
data/diagrams.json  data/diagrams/                             rendered diagrams
diagrams/                                                      D2 sources
resume.public.json                                             public resume policy
```

Scripts, tests and builds use `ATLAS_ROOT` when it is set, else an `atlas-data` checkout next to this
one, else the sample (`scripts/data-root.mjs`). Never commit real project data here: `pnpm sync`
refuses to write into this repo, and CI fails if a private project is named
(`scripts/check-private.mjs`).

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

Output: `data/projects.json` (the render model) + `data/embeddings.json`. Re-run
`pnpm sync` whenever the workspace metadata changes.

For how to read the **neighbour scores, cohesion, and semantic-search ranking** the UI shows,
see [`docs/INTERPRETING-SCORES.md`](docs/INTERPRETING-SCORES.md).

**Visibility** is computed by `computeVisibility` (`src/lib/merge.js`): a project is `public`
only if its Forgejo repo is anonymously readable (probed by `pnpm sync`; a public GitHub mirror does
not count), it is `scope: originated`, not deprecated/archived, and not on the confidential denylist — otherwise `internal` (safe default). Forks/mirrors are never public.

## Diagrams (D2)

A diagram viewer and editor for the whole portfolio, written in [D2](https://d2lang.com). It holds
per-project architecture diagrams, cross-project maps, and ideation/planning diagrams for
projects that don't exist yet. Nodes link straight to each project's Forgejo or GitHub repo.

```
diagrams/<owner>/<name>.d2        source (committed) — leading `# title:` / `# caption:` comments
  owner = a project slug          → shown on that project's page (and public if the project is)
        | portfolio               → cross-project maps        (internal-only)
        | ideas                   → planning / future projects (internal-only)
  → pnpm diagrams                 d2 CLI → data/diagrams/<owner>/<name>.svg + data/diagrams.json
```

- **Viewer:** `/diagrams/<owner>/<name>` inlines the SVG with zoom (Fit / 1:1 / ±). Clicking a
  linked node opens its repo in a new tab. `/diagrams` is a filterable gallery with
  Portfolio / Ideas / Projects sections. Project pages show their own diagrams plus **Appears
  in** (maps that link to the project).
- **Repo links on nodes:** write a shorthand and the renderer expands it from the synced snapshot:

  ```d2
  example: example {link: repo:example}        # GitHub when the project has one, else Forgejo
  mirror: mirror {link: github:example}      # GitHub (errors if there's no github.com remote)
  moot: moot {link: forgejo:moot}     # Forgejo
  atlas: atlas {link: project:atlas}  # the atlas project page
  ```

  GitHub URLs come from each checkout's own git remotes at `pnpm sync` time. Unknown projects,
  a `github:` link without a remote, and any link that isn't `http(s)://`, `/path` or `#anchor`
  fail the render with a line number.
- **Public-view safety:** a diagram owned by a public project may not link to or name an
  internal project (forks of public upstreams are exempt). There, `repo:` falls back
  to the atlas page and `forgejo:` is refused, because Forgejo is private. `portfolio` and
  `ideas` never render publicly. The build fails if any of these rules is broken.
- **Hot reload:** under `pnpm dev`, saving a `.d2` re-renders it (~100ms) and swaps it in place
  over HMR. A syntax error overlays d2's `line:col` diagnostics on the last good render.
- **Studio:** `/studio` is the full web editor (**Studio** in the nav, **edit ✎** on any diagram,
  or **New diagram** in the gallery; the old `/diagrams/<owner>/<name>/edit` URLs redirect here).
  It is a full-screen app with a filterable file tree (git status per file), tabs that keep their
  own undo history, a CodeMirror editor with D2 highlighting, autocomplete (keywords, shapes,
  `style.*`, and project names after `link: repo:`), inline error markers at d2's `line:col`, and a
  live preview that renders as you type **without writing anything**. In the preview, drag pans,
  the wheel zooms, clicking a node or edge jumps the cursor to its declaration, and the cursor's
  shape is outlined. **Save** (⌘S, optional autosave) writes the `.d2` plus its SVG and refuses
  with a conflict banner if the file changed on disk since you opened it. Rename/move, duplicate,
  delete, a per-file diff against `HEAD`, and **Commit** are built in. Commit stages and commits
  only `diagrams/`, `data/diagrams/` and `data/diagrams.json`, refuses on `main`/`master`, takes
  the `atlas` forge-lock (and refuses while another agent holds it), and never pushes.
  Available to signed-in, allowlisted viewers on the live site (push mode: commits open a PR) and
  under `pnpm dev` (local mode: commits stay on the checkout's branch). See **Deployment** below.
- **Bulk checks:** `node scripts/diagrams.mjs --validate diagrams/<owner>/*.d2` checks paths,
  links, leaks and d2 compilation without writing anything, so it is safe to run in parallel.
  `pnpm diagrams` renders whatever is stale. `pnpm diagrams:check` and the vitest gate fail CI
  when a source changed without a re-render. CI and Docker never need d2.
- **Requires** the d2 CLI for rendering (`go install oss.terrastruct.com/d2@v0.7.2`). The
  default theme is D2 Dark Mauve (200). Claude sessions have the `d2` MCP server for drafting.

## API and MCP

`/api` (**API** in the header) documents the HTTP endpoints and the local `atlas-explain` MCP
server; `/openapi.json` is the same spec as OpenAPI 3.1. Studio endpoints are listed only for
editors. The spec lives in `src/lib/apiSpec.ts`, and its test fails when a route is added or
removed without updating it. MCP tool definitions live in `scripts/explain-tools.mjs`.

The page also has an MCP server catalog. Public entries live in `src/lib/server/mcpCatalog.ts`; a
portfolio's own go in `mcpServers` in `data/instance.json`, tied to a project with
`project` and offered only when its policy allows ([`docs/ACCESS.md`](docs/ACCESS.md#mcp-servers)).

## Integrations (the "all services" seam)

Every adapter under `src/lib/server/integrations/` is server-only, reads its config from the
environment, and **degrades gracefully** — returns `null` (offline) instead of throwing, so a dead
service never breaks a page. See `.env.example` for config.

| Service | Module | Status |
| --- | --- | --- |
| Ollama (semantic search) | `ollama.ts` | ✅ v0.1 |
| Forgejo (repo status) | `forgejo.ts` | ✅ v0.1 |
| Forgejo Actions (CI status) | `actions.ts` | ✅ v0.1 |
| Grafana/telemetry (build energy) | `grafana.ts` | ⬜ stub (v0.2) |
| Forge session-cost ledger | `ledger.ts` | ✅ session share cards + per-project cost |
| Tsuzuki (role-tailored resumes) | `tsuzuki.ts` | ✅ internal `/resumes` (proxied) |
| Supabase (pins/notes/analytics) | `supabase.ts` | ⬜ stub (v0.2) |

Adding a service = drop a module that exports a `Probe<T>` and wire it into a route.

## Resumes (internal)

`/resumes` is an **internal-only** page listing role-tailored resumes. atlas **proxies** them from a
separate resume server (`TSUZUKI_URL`, loopback): `tsuzuki.ts` fetches its manifest and
`/resumes/[pdf]` streams each PDF through. When `TSUZUKI_URL` is unset the page shows an "offline
(not configured)" state.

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

## Local QA (owner only)

Project pages and the Workspace link surface Forge's local QA workflow. The panel builds
copyable GitNexus `context`/`impact` commands scoped to the selected checkout and local Git ref,
plus an offline sandbox smoke check and an interactive Pi review launcher. The owner gate is
applied in the project server loader. The browser builds the command locally; Atlas does not run
commands, open an MCP connection, or read repositories, indexes, or review output. The commands
require the Forge tools on the machine running them; see `~/Projects/forge/dispatch/LOCAL-QA.md`.
`forge review` still records the human decision separately.

## Deployment checklists (owner only)

`/workspace/deployments/<project>` tracks a project's release tasks, defined in
`data/instance.json`. Task state is stored with Node 26's built-in `node:sqlite` in
`ATLAS_DEPLOY_DIR`. An optional panel checks Cloudflare metadata (D1, Access apps, Worker domains)
with a **read-only** token or a private Cloudflare OAuth grant. Atlas never deploys, activates
content or receives write scopes.

## Password protection (optional)

The live site uses Forgejo sign-in, not a shared password (see **Deployment** below). For a
separate deploy without OAuth, HTTP Basic Auth (`src/hooks.server.ts`) can gate the whole app. It
is enabled **only** when `ATLAS_BASIC_PASSWORD` is set. The check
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
dir-slug to a project (encoding-agnostic, mirrors forge `share_links`). `PUBLIC_ATLAS_BASE`
(`https://atlas.legionofweird.dev` on the live site) keeps og:url / og:image absolute.
Deployment: see **Deployment** below.

## Deployment — one instance for everyone

atlas runs **once**, at **https://atlas.legionofweird.dev**. The deploy config, its secrets and the
real project data live in the private `atlas-data` repo. A push to `main` here (or a data change
there) makes that repo's CI copy the data over the sample, build this repo's `Dockerfile` and
recreate the container.

**Who sees what:** with `ATLAS_AUTH_SECRET` set, access comes from **Forgejo repository
permissions**, resolved per request with the viewer's own token. The full model is in
[`docs/ACCESS.md`](docs/ACCESS.md).

- **Public:** anonymous visitors get the public portfolio: projects, groups, the `/map`
  constellation, public diagrams with their D2 source, and published reports. Every route an
  anonymous visitor can reach, its downstream cost and its guard are listed in
  [`docs/PUBLIC-SURFACE.md`](docs/PUBLIC-SURFACE.md).
- **Forgejo accounts:** a signed-in account sees every project whose repo it can read on Forgejo,
  whether it owns the repo, is a collaborator, or is on an org team. It can edit diagrams in the
  studio for every repo it can write. Grant access by adding collaborators or org teams on
  Forgejo; atlas picks the change up within `ATLAS_ACCESS_TTL` (60 s).
- **Owner:** admin on the namespace repo (`ATLAS_NAMESPACE_REPO`, default `j4qfrost/atlas-data`) also
  unlocks the portfolio/ideas maps, workspace notes, private reports and resumes.
- **Break-glass:** accounts on the optional `ATLAS_AUTH_ALLOW` list are site admins on any
  provider.
- **Login methods:** Forgejo (git.legionofweird.dev) is wired. GitHub and Discord need only their
  `ATLAS_OAUTH_<P>_ID/_SECRET` set (see the top of `src/lib/server/oauth.ts`).
- **Session:** an HMAC-signed profile cookie, plus the Forgejo token set AES-256-GCM-encrypted
  in a second cookie. The token is refreshed before it expires. Grants are cached for 60 s per
  account, and every signed-in response is `private, no-store` + `Vary: cookie`.
- **Without `ATLAS_AUTH_SECRET`** the old per-process `ATLAS_VIEW` behaviour applies, which is
  what `pnpm dev` uses.

**Studio in push mode** (`ATLAS_STUDIO_PUSH=1`):
- `deploy/entrypoint.sh` clones the data repo as the base clone.
- Each editor gets their own worktree on branch `studio-<login>`. **Commit** pushes that branch and
  opens or reuses that editor's PR. It includes only diagrams of repos they can write on Forgejo.
- Merge it with a **merge commit**, not a squash, so the branch can fast-forward afterwards.
- Visitors keep seeing the published diagrams (`ATLAS_PUBLISHED_ROOT`) until that merge redeploys.

**Local development:** `pnpm dev` (`:5800`, internal view, studio in local mode, so commits stay
on the checkout's branch and never push).

## Tests & CI

vitest covers the pure logic (merge/visibility, facet filter, view shaping, cosine/text ranking,
integration fallback). `.forgejo/workflows/ci.yml` runs `check → lint → test → build` on the committed
snapshot. License: MIT. Security policy: `SECURITY.md`.

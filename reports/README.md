# reports/

Drop generated report markdown here (`<slug>.md`) and it shows up under
`/workspace/reports` in atlas (internal hub) — rendered, with a copy-share-link button.

- **Private by default.** A report is internal-only unless it opts in. The
  internal `/workspace/reports` area (gated by `requireInternal()`) shows
  everything; nothing reaches the public deploy without the opt-in below.
- **Publish to the public site** by starting the file with a frontmatter block:

  ```markdown
  ---
  public: true
  ---
  # Report title
  ```

  Public reports then appear at **`/reports`** (and `/reports/<slug>`), which
  render in every view. A private report 404s there even by exact slug. Only
  publish reports you're certain carry no internal/confidential detail.
- **Never committed.** `*.md` here is gitignored (this README is the exception)
  because reports carry security findings + infra topology. Treat the same as
  `feverfew/targets-live.toml`.
- **Slug = filename.** Must match `^[a-z0-9][a-z0-9-]{0,79}$`; the page title is
  the first `# ` heading of the body (falls back to the slug).
- **Read-only.** Unlike notes, there's no in-app editor — copy artifacts in.

Override the location with `ATLAS_REPORTS_DIR` (default `~/Projects/atlas/reports`).

Examples worth surfacing here: `feverfew/artifacts/sweep-*.md`,
`feverfew/artifacts/<target>/<date>/blue-team-recommendations.md`,
`~/infra/caddy/README.md`.

## Publishing to the deployed atlas

`reports/*.md` (top level) are **gitignored** — local/private working area, never deployed.
To publish a report, move it to **`reports/published/`** (committed) and ensure it has
`--- public: true ---` frontmatter. The Hetzner deploy sets `ATLAS_REPORTS_DIR=/app/reports/published`,
so committed reports there appear at `https://atlas.legionofweird.dev/reports` (public ones) after the
auto-deploy pipeline runs. Private (no `public: true`) reports under `published/` show only on the
tailnet-internal `/workspace/reports`.

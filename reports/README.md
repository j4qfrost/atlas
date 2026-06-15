# reports/

Drop generated report markdown here (`<slug>.md`) and it shows up under
`/workspace/reports` in atlas — rendered, with a copy-share-link button.

- **Internal only.** The reports routes call `requireInternal()`, so this area
  never renders on the public deploy (`ATLAS_VIEW=public`).
- **Never committed.** `*.md` here is gitignored (this README is the exception)
  because reports carry security findings + infra topology. Treat the same as
  `feverfew/targets-live.toml`.
- **Slug = filename.** Must match `^[a-z0-9][a-z0-9-]{0,79}$`; the page title is
  the first `# ` heading (falls back to the slug).
- **Read-only.** Unlike notes, there's no in-app editor — copy artifacts in.

Override the location with `ATLAS_REPORTS_DIR` (default `~/Projects/atlas/reports`).

Examples worth surfacing here: `feverfew/artifacts/sweep-*.md`,
`feverfew/artifacts/<target>/<date>/blue-team-recommendations.md`,
`~/infra/caddy/README.md`.

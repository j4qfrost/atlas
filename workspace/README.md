# workspace notes

Operator scratch space surfaced by atlas at **`/workspace`** (internal view only). Each
`*.md` file here is a note, editable in the browser. Note content is gitignored (this README is
the only tracked file) — these are personal/operational notes, not repo artifacts.

- **Notes** — create/edit markdown notes from `/workspace`.
- **Migration tracker** — `/workspace/migration` renders the live GoDaddy → Cloudflare migration
  workspace (`~/Projects/_ops-tracker`: `inventory.csv` as a per-domain progress table plus
  the runbook/pilot docs). To drive the migration, edit the source files in
  `_ops-tracker/`; the tracker reflects them on reload.

Override locations with `ATLAS_WORKSPACE_DIR` / `ATLAS_MIGRATION_DIR` (see `.env.example`).

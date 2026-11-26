# Diagram studio and the "should atlas be rewritten?" question

_2026-11-25_

## What shipped

`/studio` is a full-screen diagram editor inside atlas. See the README's **Studio** bullet for the
feature list and `diagrams/atlas/studio.d2` for the architecture.

| Piece | Where |
|---|---|
| Full-viewport layout | `src/routes/(app)/` route group, beside the content site in `src/routes/(site)/` |
| Studio page | `src/routes/(app)/studio/` |
| Editor | `src/lib/studio/` (`CodeEditor.svelte` + `cm.ts`: CodeMirror 6, loaded only on `/studio`; `d2lang.ts`: D2 highlighting and completion) |
| Preview | `Preview.svelte` (pan, zoom, click-to-source); `srcmap.ts` maps d2's base64 SVG ids to source lines |
| Write API | `src/routes/api/studio/*` and `…/source` (GET/PUT/DELETE) |
| Server logic | `src/lib/server/diagrams.ts` (`previewDiagram`, `renameDiagram`, `studioEntries`, `baseSha` conflicts) and `studioGit.ts` |
| Same-origin guard | `src/lib/server/sameOrigin.ts`, shared by every write surface |

The old `/diagrams/<owner>/<name>/edit` page is now a redirect to `/studio?d=<owner>/<name>`.

## Is a UI rewrite warranted? No.

Three things kept atlas from hosting a real editor. None of them was the framework.

1. **One global layout.** Every route sat inside the centered 1200px shell with a header and
   footer, so an editor could never have the whole window.
   **Fix:** SvelteKit route groups. Content pages moved to `(site)/` (URLs unchanged), and tools
   live in `(app)/` with a full-viewport layout. The root layout only loads the global tokens.
2. **The editor was one page with a `<textarea>`.** All its logic was inline in a route, with no
   reusable pieces.
   **Fix:** editor, preview and source-mapping are components and modules under `$lib/studio/`.
   CodeMirror is imported dynamically, so it adds nothing to the content pages' bundles or to SSR.
3. **There was no write layer.** There was one PUT/DELETE with an inline CSRF check, no preview
   without saving, no conflict detection, and no git.
   **Fix:** a small, tested server surface:
   - a render-only preview that writes nothing;
   - `baseSha` optimistic concurrency;
   - rename;
   - git operations limited to the diagram paths.

Everything else already suited an app. SvelteKit 2 with Svelte 5 runes handled tabs, buffers,
dialogs and live state without new libraries. The server modules stay framework-free, and every
integration fails soft instead of throwing. The design tokens in `app.css` were reused as-is.

A rewrite (a separate SPA, React, or a desktop shell) would mean re-deriving:

- the public/internal view gate;
- the diagram public-leak rules;
- the og/share pages;
- the CI staleness gate.

That buys nothing the route-group split didn't already provide.

### When the answer would change

| Trigger | What it would actually need |
|---|---|
| **Several people editing at once** | **Partly done** (2026-11-26, [`ACCESS.md`](ACCESS.md)): Forgejo-derived per-repo grants and one git worktree + PR per editor. Live co-editing of the *same* file would still need shared state (a CRDT such as Yjs). |
| ~~Editing on the Hetzner containers~~ | **Done** (atlas#7): Forgejo OAuth + allowlist, a studio clone on a volume, and commits that push a branch and open a PR. |
| **Editing more document types** (workspace notes, reports, tags) | Generalize `(app)/studio` into a workspace shell where each document type registers an editor and a preview. This is an incremental refactor, not a rewrite. |
| **Drag-to-move visual editing** | d2 lays diagrams out automatically, so positions aren't stored in the source. Structured edits (rename a node, set a shape or style from a property panel) would go through d2's Go `oracle` API, behind a small sidecar or d2's WASM build. Click-to-source plus completion is the right model for a text-first format. |

## Safety notes

- Every studio route calls `assertEditable()`: Forgejo write access on at least one owner, and
  either `pnpm dev` or `ATLAS_DIAGRAMS_EDIT=1`. Otherwise it returns 404. Every read or write of
  one diagram also calls `assertCanEdit(owner)`, which needs write on *that* owner's repo (403 if
  the viewer can only read it). See [`ACCESS.md`](ACCESS.md).
- In push mode each editor works in their own git worktree on `studio-<login>`, so editors never
  see or commit each other's work.
- Every write checks same-origin.
- Preview renders are capped at two concurrent `d2` processes (429 beyond that).
- Commits:
  - stage and commit only `diagrams/`, `data/diagrams/` and `data/diagrams.json`, using
    `git commit -- <paths>`, so unrelated staged work is never included;
  - are refused on `main`, `master` or a detached HEAD;
  - take the `atlas` forge-lock and refuse with 423 while another agent holds it;
  - never push.

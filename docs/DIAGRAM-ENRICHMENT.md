# Diagram enrichment standard

How an atlas D2 diagram carries enough meaning that a reader (and the right-click **Explain**
feature) can understand a node without opening the repo. Applies to every
`diagrams/<owner>/<name>.d2`.

## Why

Sweep of the 56 diagrams / 945 project nodes (2026-11-25):

| layer | before |
|---|---|
| `tooltip:` on any node | **0 / 56 diagrams** |
| nodes anchored to code/docs (`@src`/`@doc`) | **0** |
| nodes whose name resolves to a code path by convention (`crates/moot-conductor`) | 441 (47%) |
| nodes explainable only from loose README mentions | 399 (42%) |
| nodes with no retrievable context at all | 105 (11%) |
| edge crossings (dagre) | 124 in 36 diagrams |

Labels compensate by packing three lines of text into each box (`"moot-conductor\narbiter loop
(collaboration)\nsilo fan-out"`), which is what makes the diagrams hard to scan. Meanwhile most
projects already document their modules well (`//!`, docstrings, `@moduledoc`). The standard
moves explanation out of the box label and into anchors that point at that documentation.

## The four layers

```d2
# Owns the arbiter loop: Smith (is_conductor) picks the next speaker and decides convergence.
# @src crates/moot-conductor
# @doc docs/phase2d-operational.md#multi-vm
conductor: moot-conductor {
  tooltip: Runs a council session turn by turn (collaboration) or fans out (silo)
}
```

1. **Label: a name, not a paragraph.** One line, ideally the crate, module or service name. At
   most one short second line for a qualifier the reader needs at a glance. Everything else moves
   to the tooltip or notes.
2. **`tooltip:` gives one sentence, ≤ 100 chars, on what the node does.** d2 renders it as native
   hover text, so it costs nothing at runtime and works on the public site.
3. **Anchors (`# @src`, `# @doc`) are comment lines directly above the node, or inside its block.**
   - `@src <path>` is a file or directory in the node's repo. A directory resolves to its
     README / `lib.rs` / `__init__.py` / `index.ts` / `main.go` …
   - `@doc <file.md>#<heading>` is one section of a markdown doc.
   - `@src <project>:<path>` points into a sibling project (portfolio maps).
   - Several are allowed, comma- or space-separated. The node's repo is the diagram owner, or the
     project a containing node links to (`link: repo:x`).
4. **Notes are any other comment lines above the node.** They hold author intent the code doesn't
   say: why the node exists here, what's planned, a known sharp edge. They never render, and the
   explainer reads them as "author notes".

Comments are invisible to d2 and to readers of the public site. The public leak gate
(`publicLeaks`) ignores comment lines, so anchors may name internal paths. The explainer's
public-view scrub (`scrubForView`) still keeps internal project names and citations out of
public explanations.

### When to anchor

Anchor every node for which the `atlas-explain` MCP tool `diagram_nodes` reports coverage
`mention` or `none`. `convention` nodes are fine unless the convention picks the wrong file.
Containers (a workspace, a host) usually don't need anchors because their children carry them.

## Readability: the untangle post-harness

Every render (`pnpm diagrams`, studio save and preview) runs through `renderBest` in
`scripts/diagrams.mjs`:

- It scores the dagre layout by **edge crossings** between unrelated edges, read straight from the
  SVG (`scripts/untangle.mjs`).
- At ≥ 2 crossings it also renders **elk** and switches only when elk removes ≥ 2 crossings and
  ≥ 25%, **and** doesn't grow the canvas > 1.35× or widen it past 2.2:1. The viewer fits width,
  so a wide strip shrinks text; a tall layout just scrolls.
- An author's pin always wins: `vars: { d2-config: { layout-engine: dagre } }`.
- The pick and score are recorded in `data/diagrams.json` (`layout`, `tangle`). A re-render that
  increases crossings prints a warning. It never fails the build.

`pnpm diagrams --tangle` lists the worst diagrams and the edges involved in the most crossings.
Use it to restructure when no engine can fix the layout (e.g. `portfolio/infrastructure`, where
the `oregano → *` secret edges cross everything). Typical fixes:
- group the fan-out targets into one container and draw one edge to the container
- move a hub node (oregano, forge) to the side its edges go to
- split a map into two diagrams

`pnpm diagrams --enrichment` reports tooltip / anchor / notes coverage per diagram.

## Explanations (right-click → Explain)

Right-clicking a node in the viewer opens a menu with **Explain this node**, highlight, open link
and copy id. The panel shows a 2–3 sentence summary, **More detail** (bullets + numbered
sources), and 👍/👎.

```
viewer ──GET /diagrams/<o>/<n>/explain?node=id──▶ box (cache, signals, queue)
                                                   │ ATLAS_EXPLAIN_API (tailnet :8452)
                                                   ▼
                       snowman: scripts/explain-server.mjs ── retrieval (explain-context.mjs)
                                                           └─ gemma4:12b via Ollama (explain-core.mjs)
Claude Code ──MCP stdio──▶ scripts/explain-mcp.mjs (same retrieval + explainer)
```

- **Retrieval is deterministic; the model only summarizes.** Retrieval reads anchors, then the
  convention, then README / CLAUDE.md / docs mentions. From code it reads only the doc layer
  (module docs, item docs), and only from git-tracked files inside the repo, with secret-shaped
  lines redacted. The small model gets the excerpts as quoted data, with no tools. Citations come
  from retrieval, `[n]` markers are validated, and output that looks steered by an excerpt is
  discarded in favour of a deterministic fallback.
- **Generation runs on snowman, where the checkouts and Ollama are.** The box caches and serves
  stale content while it revalidates. On a cache miss, signed-in viewers wait for generation
  (~3 s); the public view only queues it.

### Usage signals → rebuilds

Each signal's weight goes into a dissatisfaction rate, computed over views plus a prior of 5
silent views (`src/lib/explainPolicy.ts`):

| signal | weight | meaning |
|---|---|---|
| `details` — clicked **More detail** | +1 | the summary wasn't enough on its own |
| `down` 👎 | +3 | explicit |
| `reopen` — same node again within 10 min | +0.75 | it didn't stick |
| `bounce` — closed < 3 s without interacting | +0.5 | didn't answer "what is this" |
| `cite` — opened a source excerpt | +0.25 | weak; curiosity or a gap |
| `up` 👍 | −3 | explicit |
| `dwell` — open ≥ 15 s | −1 | was read |
| `copy` | −1 | was useful enough to copy |

A behavioral rebuild is deliberately conservative. It requires **all** of:
- rate ≥ 0.6
- ≥ 5 views
- complaints from ≥ 3 distinct sessions
- ≥ 7 days since the last build (1 day if ≥ 2 👎 and no 👍)
- ≤ 3 rebuilds per node per 90 days
- ≤ 20 rebuilds per day box-wide

The rebuild prompt names the dominant signal. For example, frequent `details` produces "fold the
most important detail into the summary". After ≥ 8 views, a rebuild that scores worse than its
predecessor by > 0.15 is **rolled back and pinned for 30 days**.

Non-behavioral staleness follows its own clock:
- **diagram drift**: the node's label, neighbors or anchors changed, so it rebuilds immediately
- **source drift**: cited excerpts are re-hashed weekly, and a rebuild follows when they change
- **model fallback**: retried after 1 h
- **TTL**: 120 days

### Running it

```sh
# snowman — the explain service (systemd: deploy/atlas-explain.service), exposed to the box:
node scripts/explain-server.mjs                      # 127.0.0.1:8087
tailscale serve --bg --tcp 8452 tcp://127.0.0.1:8087

# box — compose env: ATLAS_EXPLAIN_API=http://<snowman-tailnet-ip>:8452, volume → /srv/explain

# Claude Code — enrichment authoring with the same retrieval:
claude mcp add atlas-explain -- node ~/Projects/atlas/scripts/explain-mcp.mjs
```

Env: `ATLAS_EXPLAIN_MODEL` (default `gemma4:12b`), `OLLAMA_URL`, `ATLAS_EXPLAIN_TOKEN` (optional
bearer between box and snowman), `ATLAS_WORKSPACE_ROOT` (default `~/Projects`),
`ATLAS_EXPLAIN_DIR` (box cache, default `.explain-cache/`), `ATLAS_UNTANGLE=0` (disable the
harness).

# Reading the scores in atlas

atlas surfaces a few numbers derived from **embeddings** — vector representations of each
project's `blurb` (from `project-tags.json`), produced by Ollama `mxbai-embed-large` (1024-dim).
Similarity between two projects is the **cosine similarity** of their vectors: a number in
`0–1` where higher means "more semantically alike." This page explains every score the UI shows.

## Neighbour score — project page → *Related works (embedding neighbours)*

Each related-works row shows a **score like `0.72`**.

- **What it is:** cosine similarity between *this* project's blurb embedding and the neighbour's.
- **Range:** `0–1`. Higher = the two project descriptions are closer in meaning. In practice
  most real neighbours land ~`0.55–0.85`; below ~`0.5` the link is weak.
- **★ (star):** this neighbour is also a **hand-picked** sibling (the `related[]` list in
  `project-tags.json`), not just an embedding match. A starred row that also scores high is a
  strong relationship; a starred row that scores *low* means your hand-pick and the embeddings
  disagree — worth a look.
- **chips under a row:** shared `domains`/`substrates` (the `tag_overlap`) — overlap on the
  human-assigned tags, independent of the embedding score.
- Only the **top 8** neighbours are shown. A greyed/dimmed row is a neighbour that isn't in the
  current view (e.g. an internal project while you're browsing the public view).

## Cohesion — *Orchestration groups* page (`/groups`)

Each group shows **`cohesion 0.88`**.

- **What it is:** the **mean cosine similarity of the group's members to their cluster centroid**
  (the average vector of the group). It measures how *tight* the cluster is.
- **Range:** `0–1`. Higher = a more homogeneous, focused group; lower = a broader, catch-all
  group. For example a 3-project `drug-discovery/bio-pharma` group at `0.89` is far tighter than
  an 11-project `benchmark-eval/devtools-ci` group at `0.78`.
- **Members are ordered by centrality** — the most representative project of the group first.
- **Label** is auto-derived from the two most common `domains` across the group's members.
- Groups come from **spherical k-means** (`k=8`, fixed `seed=42`) over the embeddings — so the
  partition is deterministic: the same inputs always produce the same groups.

## Semantic search — home page, "semantic" toggle

When the semantic toggle is on, typing a query ranks projects by the cosine similarity of *your
query's* embedding to each project's blurb — "ranked by meaning," not keyword match. The note
under the search bar tells you which mode ran:

- **"ranked by meaning (Ollama embeddings)"** — the live semantic ranking.
- **"Ollama offline — fell back to text match"** — Ollama wasn't reachable, so it degraded to a
  plain substring match (the integration seam never throws; it degrades).

## Where the numbers come from (pipeline)

```
project-tags.json (blurbs)
      │  Ollama mxbai-embed-large (1024-dim)
      ▼
.project-index/embeddings.json  ──►  neighbours.json  (cosine, per project)
      │                                groups.json     (spherical k-means, k=8, seed=42)
      ▼  pnpm sync
data/projects.json (committed render model)
```

Regenerate with `.project-index/embed_index.py` (neighbours + `--groups`), then `pnpm sync` to
refresh atlas's committed snapshot. See the workspace `PROJECT-TAGS.md` for the index rationale.

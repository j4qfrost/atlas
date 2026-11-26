// Shared types for atlas. The merge/normalize logic lives in merge.js (plain ESM so the
// node sync script can import it without a transpile step); these interfaces describe its
// inputs and output.

/** A project entry as it appears in ~/Projects/project-tags.json (the semantic layer). */
export interface RawProject {
  name: string;
  path: string;
  stack: string;
  kind: string;
  domains: string[];
  substrates: string[];
  status: string;
  related: string[];
  blurb: string;
}

/** A project entry as it appears in ~/Projects/projects-tags.yml (the filter layer). */
export interface YmlTag {
  language?: string;
  status?: string;
  type?: string;
  runtime?: string;
  scope?: string;
  ml_bound?: boolean;
  at_protocol?: boolean;
  public?: boolean;
  notes?: string;
}

/** One ranked neighbour from .project-index/neighbors.json. */
export interface Neighbor {
  name: string;
  score: number;
  tag_overlap: string[];
  hand_related: boolean;
}

/** A k-means orchestration group from .project-index/groups.json. */
export interface Group {
  label: string;
  members: string[];
  cohesion: number;
}

export type Visibility = 'public' | 'internal';

/** The merged record the app renders. One per project in project-tags.json. */
export interface ProjectRecord {
  name: string;
  path: string;
  stack: string;
  kind: string;
  status: string;
  blurb: string;
  domains: string[];
  substrates: string[];
  related: string[];
  // from projects-tags.yml — optional (absent for projects without a yml entry)
  language?: string;
  type?: string;
  runtime?: string;
  scope?: string;
  ml_bound?: boolean;
  at_protocol?: boolean;
  public?: boolean;
  notes?: string;
  // computed by the sync pipeline
  visibility: Visibility;
  neighbors: Neighbor[];
  group: { label: string; cohesion: number } | null;
  repo: { forgejo: string; github: string | null };
}

/** Active facet selections used to filter the project grid. */
export interface Facets {
  stack: string[];
  kind: string[];
  status: string[];
  domains: string[];
  language: string[];
  runtime: string[];
  ml_bound: string[];
  at_protocol: string[];
}

/** Per-value counts for one facet axis (value -> number of matching projects). */
export type FacetCounts = Record<keyof Facets, Record<string, number>>;

/** Result row from the semantic / text search endpoint. */
export interface SearchHit {
  name: string;
  score: number;
}

/** Live repo + CI status for a project (all fields null when a service is offline). */
export interface LiveStatus {
  repo: {
    online: boolean;
    last_commit_at: string | null;
    last_commit_message: string | null;
    default_branch: string | null;
    html_url: string | null;
  } | null;
  ci: {
    online: boolean;
    status: string | null; // success | failure | running | pending | …
    build_number: number | null;
    html_url: string | null;
  } | null;
}

/** One rendered D2 diagram, as recorded in data/diagrams.json by scripts/diagrams.mjs. */
export interface DiagramMeta {
  project: string;
  name: string;
  title: string;
  caption: string;
  /** projects this diagram links to via forgejo:/github:/repo:/project: shorthands */
  links?: string[];
  /** sha256 of the .d2 source at render time — the staleness gate compares against this. */
  sourceSha: string;
  /** sha256 of the link-expanded source d2 rendered — changes when a synced repo URL changes */
  renderSha?: string;
  /** sha256 of the rendered SVG — its prefix is the cache-busting `?v=`. */
  svgSha: string;
  /** layout engine the untangle harness picked (scripts/untangle.mjs) */
  layout?: string;
  /** readability score of the committed render */
  tangle?: { crossings: number; edges: number; alternatives?: Record<string, number> };
}

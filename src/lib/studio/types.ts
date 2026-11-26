// Shared (client + server) studio types.

export interface Diagnostic {
  /** 1-based; 0 when d2 gave no position */
  line: number;
  col: number;
  message: string;
}

export type PreviewResult =
  | { ok: true; svg: string; title: string; caption: string; links: string[] }
  | { ok: false; error: string; diagnostics: Diagnostic[] };

export interface StudioEntry {
  project: string;
  name: string;
  title: string;
  /** a source exists but has no manifest entry (never rendered, or its last render failed) */
  unrendered: boolean;
}

export interface FileStatus {
  /** repo-relative path */
  path: string;
  /** porcelain XY, e.g. " M", "??", "A ", " D" */
  code: string;
  /** owner/name when the path is a diagram source */
  id: string | null;
}

export interface GitState {
  available: boolean;
  branch: string | null;
  protectedBranch: boolean;
  files: FileStatus[];
  /** push mode (unified deploy): commits push the branch and open a PR into `base` */
  push?: { base: string } | null;
  error?: string;
}

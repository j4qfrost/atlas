// Types for scripts/diagrams.mjs (plain ESM so node runs it without a transpile step).
import type { DiagramMeta } from '../src/lib/types';

export const ROOT: string;
export const SRC_DIR: string;
export const OUT_DIR: string;
export const MANIFEST: string;
/** the checkout the current call reads/writes (per-request studio worktree, else ROOT) */
export function root(): string;
export const SEGMENT_RE: RegExp;
export const NAMESPACES: Record<string, string>;
export function isValidOwner(owner: string): boolean;
export function projectVisibility(): Map<string, string>;
export function publicLeaks(owner: string, source: string, vis?: Map<string, string>): string[];
export function projectRepos(): Map<string, { forgejo: string; github: string | null }>;
export function resolveLinks(
  source: string,
  repos?: Map<string, { forgejo: string; github: string | null }>,
  opts?: { publicOwner?: boolean }
): { source: string; projects: string[]; errors: string[] };

export interface DiagramId {
  project: string;
  name: string;
}
export type RenderResult = { ok: true; svg: string } | { ok: false; error: string };
export type SourceResult =
  | (DiagramMeta & { ok: true })
  | (DiagramId & { ok: false; error: string; missing?: boolean });

export function sha256(s: string): string;
export function knownProjects(): Set<string>;
export function parseSourcePath(abs: string): DiagramId | null;
export function sourcePath(project: string, name: string): string;
export function svgPath(project: string, name: string): string;
export function parseMeta(source: string, name: string): { title: string; caption: string };
export function renderD2(
  source: string,
  opts?: { timeoutMs?: number; layout?: string }
): Promise<RenderResult>;
export interface Tangle {
  crossings: number;
  edges: number;
  alternatives?: Record<string, number>;
}
export function renderBest(
  source: string,
  opts?: { timeoutMs?: number }
): Promise<
  { ok: true; svg: string; layout: string; tangle: Tangle } | { ok: false; error: string }
>;
export function renderInput(
  project: string,
  source: string
): { source: string; projects: string[]; errors: string[] };
export function readManifest(): Promise<DiagramMeta[]>;
export function listSources(): Promise<(DiagramId & { path: string })[]>;
export function renderSource(project: string, name: string): Promise<SourceResult>;
export function removeSource(project: string, name: string): Promise<void>;
export function staleSources(): Promise<(DiagramId & { path: string })[]>;
export function orphanEntries(): Promise<DiagramMeta[]>;

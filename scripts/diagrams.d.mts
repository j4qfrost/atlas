// Types for scripts/diagrams.mjs (plain ESM so node runs it without a transpile step).
import type { DiagramMeta } from '../src/lib/types';

export const ROOT: string;
export const SRC_DIR: string;
export const OUT_DIR: string;
export const MANIFEST: string;
export const SEGMENT_RE: RegExp;

export interface DiagramId {
  project: string;
  name: string;
}
export type RenderResult = { ok: true; svg: string } | { ok: false; error: string };
export type SourceResult =
  | (DiagramMeta & { ok: true })
  | (DiagramId & { ok: false; error: string });

export function sha256(s: string): string;
export function knownProjects(): Set<string>;
export function parseSourcePath(abs: string): DiagramId | null;
export function sourcePath(project: string, name: string): string;
export function svgPath(project: string, name: string): string;
export function parseMeta(source: string, name: string): { title: string; caption: string };
export function renderD2(source: string, opts?: { timeoutMs?: number }): Promise<RenderResult>;
export function readManifest(): Promise<DiagramMeta[]>;
export function listSources(): Promise<(DiagramId & { path: string })[]>;
export function renderSource(project: string, name: string): Promise<SourceResult>;
export function removeSource(project: string, name: string): Promise<void>;
export function staleSources(): Promise<(DiagramId & { path: string })[]>;
export function orphanEntries(): Promise<DiagramMeta[]>;

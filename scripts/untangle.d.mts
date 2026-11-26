// Types for scripts/untangle.mjs.
export const ENGINES: string[];
export const MIN_GAIN: number;
export const MAX_AREA_GROWTH: number;
export const MAX_ASPECT: number;
export interface UEdge {
  id: string;
  src: string;
  dst: string;
  pts: [number, number][];
}
export interface Score {
  edges: number;
  crossings: number;
  length: number;
  area: number;
  aspect: number;
  score: number;
}
export function decodeId(cls: string): string | null;
export function flattenPath(d: string, samples?: number): [number, number][];
export function extractEdges(svg: string): UEdge[];
export function crossingPairs(edges: UEdge[]): [string, string][];
export function scoreSvg(svg: string): Score;
export function pinnedEngine(source: string): string | null;
export function pickLayout(
  renders: Record<string, string>,
  base?: string
): { engine: string; scores: Record<string, Score>; reason: string };

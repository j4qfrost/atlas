// Types for scripts/d2nodes.mjs.
export interface D2Node {
  id: string;
  key: string;
  label: string;
  tooltip: string;
  link: string;
  notes: string[];
  src: string[];
  doc: string[];
  line: number;
}
export interface D2Edge {
  src: string;
  dst: string;
  label: string;
  line: number;
}
export interface NodeDescriptor {
  project: string;
  diagram: string;
  title: string;
  caption: string;
  id: string;
  key: string;
  label: string;
  tooltip: string;
  notes: string[];
  anchors: { src: string[]; doc: string[] };
  repo: string;
  parents: string[];
  children: string[];
  neighbors: { dir: 'in' | 'out'; node: string; label: string }[];
  line: number;
}
export function parseD2(source: string): { nodes: Map<string, D2Node>; edges: D2Edge[] };
export function describeNode(
  source: string,
  id: string,
  opts?: { project?: string; diagram?: string; title?: string; caption?: string }
): NodeDescriptor | null;
export function enrichmentCoverage(source: string): {
  nodes: number;
  tooltip: number;
  anchored: number;
  notes: number;
};

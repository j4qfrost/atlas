// Types for scripts/explain-context.mjs.
export const WORKSPACE: string;
export function projectRoot(project: string, root?: string): string | null;
export function trackedFiles(repo: string): string[];
export function safeRead(repo: string, rel: string, tracked?: Set<string>): string | null;
export function terms(desc: object): string[];
export function docLayer(text: string, path: string): string;
export function gatherContext(
  desc: object,
  opts?: { root?: string }
): {
  repo: string;
  snippets: { repo: string; path: string; line: number; kind: string; text: string }[];
  sourceHash: string;
  coverage: 'anchor' | 'convention' | 'mention' | 'none';
  terms: string[];
};

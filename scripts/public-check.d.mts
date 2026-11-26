// Types for scripts/public-check.mjs.
export function repoBase(webUrl: string): string | null;
export function probe(
  base: string,
  fetchImpl?: typeof fetch
): Promise<'public' | 'private' | 'unknown'>;
export function resolveReadable(
  projects: { name: string; repo?: { github?: string | null; forgejo?: string | null } }[],
  fetchImpl?: typeof fetch
): Promise<{ readable: Record<string, boolean>; unknown: { name: string; urls: string[] }[] }>;

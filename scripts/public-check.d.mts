// Types for scripts/public-check.mjs.
export function apiUrl(webUrl: string): string | null;
interface RepoRec {
  name: string;
  visibility: string;
  repo?: { github?: string | null; forgejo?: string | null };
}
export function resolveReadable(
  projects: RepoRec[],
  fetchImpl?: typeof fetch
): Promise<{ readable: Record<string, boolean>; unknown: { name: string; urls: string[] }[] }>;
export function checkPublicReadable(
  projects: RepoRec[],
  fetchImpl?: typeof fetch
): Promise<{ downgrade: { name: string; reason: string }[]; unknown: { name: string; urls: string[] }[] }>;

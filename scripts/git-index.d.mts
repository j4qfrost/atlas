// Types for scripts/git-index.mjs.
export function gitDir(repo: string): string | null;
export function parseIndex(buf: Buffer, hashLen?: number): string[] | null;
export function trackedPaths(repo: string): string[] | null;

// Types for scripts/explain-core.mjs.
export const PROMPT_VERSION: number;
export const MODEL: string;
export function clean(s: unknown, max: number, nSnippets: number): string;
export function validate(
  raw: unknown,
  nSnippets: number
): { summary: string; details: string[] } | null;
export function fallback(desc: object, ctx: object): { summary: string; details: string[] };
export function buildPrompt(desc: object, ctx: object, hint?: string): string;
export function explainNode(desc: object, opts?: { hint?: string; root?: string }): Promise<object>;

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { apiSpec } from './apiSpec';

const ROUTES = join(import.meta.dirname, '../routes');

// Browser plumbing and owner-only pages, deliberately not part of the API.
const EXCLUDED = [
  '/auth/',
  '/play',
  '/playground/',
  '/workspace/',
  '/resumes/',
  '/s/',
  '/project/'
];

/** Route files → { OpenAPI path: lower-case methods }. */
function routes(): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const file of readdirSync(ROUTES, { recursive: true, encoding: 'utf8' })) {
    if (!file.endsWith('+server.ts')) continue;
    const url = `/${file}`
      .replace(/\/\+server\.ts$/, '')
      .replace(/\/\([^)]+\)/g, '')
      .replace(/\[([^\]]+)\]/g, '{$1}');
    if (EXCLUDED.some((p) => url === p || (p.endsWith('/') && url.startsWith(p)))) continue;
    const src = readFileSync(join(ROUTES, file), 'utf8');
    out[url] = [...src.matchAll(/export const (GET|POST|PUT|DELETE|PATCH)\b/g)]
      .map((m) => m[1].toLowerCase())
      .sort();
  }
  return out;
}

describe('apiSpec', () => {
  it('lists exactly the API routes and their methods', () => {
    const documented = Object.fromEntries(
      Object.entries(apiSpec({ studio: true }).paths).map(([p, item]) => [
        p,
        Object.keys(item).sort()
      ])
    );
    expect(documented).toEqual(routes());
  });

  it('hides the editing endpoints from non-editors', () => {
    const paths = Object.keys(apiSpec({ studio: false }).paths);
    expect(paths.filter((p) => p.includes('studio') || p.endsWith('/source'))).toEqual([]);
  });
});

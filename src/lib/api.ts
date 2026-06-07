// Typed client for atlas's own /api/* endpoints. Mirrors the juniper/mallow client shape
// (private json<T>() with detail-aware error parsing). These call same-origin SvelteKit
// endpoints, so no base URL is needed in the browser.

import type { LiveStatus, SearchHit } from './types.js';

export interface SearchResponse {
  mode: 'semantic' | 'text';
  hits: SearchHit[];
}

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    headers: { 'content-type': 'application/json' },
    ...init
  });
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try {
      const body = (await res.json()) as { detail?: string; message?: string };
      detail = body?.detail ?? body?.message ?? detail;
    } catch {
      // non-JSON error body — keep the status line
    }
    throw new Error(detail);
  }
  return (await res.json()) as T;
}

/** Rank projects for a free-text query. Server falls back to text match if Ollama is offline. */
export function searchProjects(query: string): Promise<SearchResponse> {
  return json<SearchResponse>('/api/search', {
    method: 'POST',
    body: JSON.stringify({ query })
  });
}

/** Live repo + CI status for one project. Fields are null when a service is unreachable. */
export function projectStatus(name: string): Promise<LiveStatus> {
  return json<LiveStatus>(`/api/status/${encodeURIComponent(name)}`);
}

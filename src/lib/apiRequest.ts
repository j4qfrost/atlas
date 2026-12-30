// Turn a documented operation plus filled-in values into a request, for the /api page's
// "Try it" forms and curl examples.

import type { Operation } from './apiSpec';
import { shellQuote } from './mcpClients';

/** Starting values, chosen to return something on the public site. */
const EXAMPLES: Record<string, string> = { name: 'atlas', project: 'atlas', node: 'browser' };
const BODIES: Record<string, object> = {
  '/api/search': { query: 'social network' },
  '/diagrams/{project}/{name}/explain': {
    node: 'browser',
    event: 'view',
    session: 'example-session'
  }
};

/** Endpoints the page can call: read-only, readable output, and they queue no work. */
const TRYABLE = new Set([
  'post /api/search',
  'get /api/status/{name}',
  'get /diagrams/{project}/{name}.d2'
]);
export const isTryable = (method: string, path: string) => TRYABLE.has(`${method} ${path}`);

export const exampleValues = (path: string, op: Operation): Record<string, string> =>
  Object.fromEntries(
    (op.parameters ?? [])
      .filter((p) => p.required)
      .map((p) => [
        p.name,
        p.name === 'name' && path.startsWith('/diagrams/')
          ? 'architecture'
          : (EXAMPLES[p.name] ?? '')
      ])
  );

export const exampleBody = (path: string, op: Operation): string =>
  op.requestBody ? JSON.stringify(BODIES[path] ?? {}) : '';

export function requestUrl(path: string, op: Operation, values: Record<string, string>): string {
  const url = path.replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(values[k] ?? ''));
  const q = new URLSearchParams(
    (op.parameters ?? [])
      .filter((p) => p.in === 'query' && values[p.name])
      .map((p) => [p.name, values[p.name]])
  );
  return q.size ? `${url}?${q}` : url;
}

export function curl(method: string, url: string, body: string): string {
  const words = ['curl', ...(method === 'get' ? [] : ['-X', method.toUpperCase()]), url];
  if (body) words.push('-H', 'content-type: application/json', '-d', body);
  return words.map(shellQuote).join(' ');
}

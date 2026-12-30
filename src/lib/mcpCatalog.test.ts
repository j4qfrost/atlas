import { describe, expect, it } from 'vitest';
import { curl, exampleValues, requestUrl } from './apiRequest';
import { apiSpec } from './apiSpec';
import { CLIENTS, shellQuote, snippet } from './mcpClients';
import { Access } from './server/access';
import { CATALOG, mcpCatalog } from './server/mcpCatalog';
import { instance } from './server/instance';
import { requestContext } from './server/requestView';

const server = (id: string) => CATALOG.find((s) => s.id === id) as (typeof CATALOG)[number];

describe('mcp catalog', () => {
  it('has unique ids and https links and endpoints', () => {
    expect(new Set(CATALOG.map((s) => s.id)).size).toBe(CATALOG.length);
    for (const s of CATALOG) {
      expect(s.docs).toMatch(/^(https:\/\/|\/)/);
      if (s.connection.type === 'http') expect(s.connection.url).toMatch(/^https:\/\//);
    }
  });

  it('never sends private projects’ servers to an anonymous viewer', () => {
    const seen = requestContext.run({ view: 'public', access: Access.anonymous() }, mcpCatalog);
    expect(seen.map((s) => s.id)).toContain('atlas-explain');
    const hidden = instance.mcpServers.map((s) => s.id);
    expect(hidden.length).toBeGreaterThan(0);
    for (const id of hidden) expect(seen.map((s) => s.id)).not.toContain(id);
    expect(JSON.stringify(seen)).not.toContain('"project"');
  });

  it('writes a valid snippet for every client', () => {
    expect(snippet(server('github'), 'claude')).toBe(
      "claude mcp add --transport http github https://api.githubcopilot.com/mcp --header 'Authorization: Bearer YOUR_GITHUB_PAT'"
    );
    expect(snippet(server('playwright'), 'claude')).toBe(
      'claude mcp add playwright -- npx @playwright/mcp@latest'
    );
    expect(snippet(server('svelte'), 'codex')).toBe(
      '[mcp_servers.svelte]\nurl = "https://mcp.svelte.dev/mcp"'
    );
    expect(JSON.parse(snippet(server('svelte'), 'vscode')).servers.svelte.type).toBe('http');
    for (const s of CATALOG)
      for (const c of CLIENTS) expect(snippet(s, c.id)).not.toContain('undefined');
  });
});

describe('api requests', () => {
  it('fills, encodes and quotes', () => {
    const path = '/diagrams/{project}/{name}/explain';
    const op = apiSpec({ studio: false }).paths[path].get;
    if (!op) throw new Error('missing');
    expect(requestUrl(path, op, exampleValues(path, op))).toBe(
      '/diagrams/atlas/architecture/explain?node=browser'
    );
    expect(requestUrl('/api/status/{name}', { ...op, parameters: [] }, { name: '../x y' })).toBe(
      '/api/status/..%2Fx%20y'
    );
    expect(curl('post', '/s', `{"q":"it's"}`)).toContain(`'{"q":"it'\\''s"}'`);
    expect(shellQuote('$(id)')).toBe("'$(id)'");
  });
});

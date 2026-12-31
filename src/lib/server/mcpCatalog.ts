// The curated MCP server catalog on /api. Install details come from each project's own docs
// (checked 2026-12-30). A portfolio adds its own servers in data/instance.json (`mcpServers`). An
// entry with `project` is offered only when abac.ts permits it for the viewer, so keep this server-only.
// Entries without one are third-party servers anyone can install; no portfolio policy applies.

import type { McpConnection, McpServer } from '$lib/mcpClients';
import { decide, resourceFor } from './abac';
import { currentAccess, projectLevel } from './data';
import { instance } from './instance';

export type CatalogEntry = Omit<McpServer, 'readOnly'> & {
  project?: string;
  /** some of its tools change things */
  writes?: boolean;
  /** how to start it without those tools */
  readOnlyConnection?: McpConnection;
};

const REFERENCE = 'https://github.com/modelcontextprotocol/servers/tree/main/src';
const npx = (...args: string[]) => ({ type: 'stdio' as const, command: 'npx', args });
const uvx = (...args: string[]) => ({ type: 'stdio' as const, command: 'uvx', args });
const http = (url: string) => ({ type: 'http' as const, url });

export const CATALOG: CatalogEntry[] = [
  {
    id: 'atlas-explain',
    title: 'Atlas Explain',
    publisher: 'atlas',
    category: 'Atlas',
    project: 'atlas',
    description: 'Look up and explain the nodes of an atlas architecture diagram.',
    docs: '/api#atlas-explain',
    connection: {
      type: 'stdio',
      command: 'node',
      args: ['/path/to/atlas/scripts/explain-mcp.mjs']
    },
    access: 'none',
    requires: 'A clone of the atlas repo and Node.js 26+'
  },
  {
    id: 'context7',
    title: 'Context7',
    publisher: 'Upstash',
    category: 'Docs',
    description: 'Current, version-specific documentation for programming libraries.',
    docs: 'https://github.com/upstash/context7',
    connection: http('https://mcp.context7.com/mcp'),
    access: 'none',
    requires: 'nothing to start; a free API key raises the rate limits'
  },
  {
    id: 'svelte',
    title: 'Svelte',
    publisher: 'Svelte',
    category: 'Docs',
    description: 'Official Svelte and SvelteKit documentation, plus checks for Svelte code.',
    docs: 'https://svelte.dev/docs/mcp/overview',
    connection: http('https://mcp.svelte.dev/mcp'),
    access: 'none'
  },
  {
    id: 'cloudflare-docs',
    title: 'Cloudflare Docs',
    publisher: 'Cloudflare',
    category: 'Docs',
    description: 'Search the Cloudflare developer documentation.',
    docs: 'https://github.com/cloudflare/mcp-server-cloudflare',
    connection: http('https://docs.mcp.cloudflare.com/mcp'),
    access: 'none'
  },
  {
    id: 'playwright',
    title: 'Playwright',
    publisher: 'Microsoft',
    category: 'Browser',
    description: 'Drive a real browser: navigate, click, fill in forms and take screenshots.',
    docs: 'https://github.com/microsoft/playwright-mcp',
    connection: npx('@playwright/mcp@latest'),
    access: 'none',
    requires: 'Node.js 20+',
    caution: 'Acts on live sites with whatever session the browser has.'
  },
  {
    id: 'chrome-devtools',
    title: 'Chrome DevTools',
    publisher: 'Google Chrome',
    category: 'Browser',
    description:
      'Debug pages in Chrome: performance traces, network requests and console messages.',
    docs: 'https://github.com/ChromeDevTools/chrome-devtools-mcp',
    connection: npx('-y', 'chrome-devtools-mcp@latest', '--no-usage-statistics'),
    access: 'none',
    requires: 'Node.js LTS and Chrome',
    caution: 'Exposes browser contents to the agent. This setup turns off usage statistics.'
  },
  {
    id: 'github',
    title: 'GitHub',
    publisher: 'GitHub',
    category: 'Code',
    description: 'Work with repositories, issues, pull requests and Actions.',
    docs: 'https://github.com/github/github-mcp-server',
    connection: {
      type: 'http',
      url: 'https://api.githubcopilot.com/mcp',
      headers: { Authorization: 'Bearer YOUR_GITHUB_PAT' }
    },
    access: 'token',
    caution: 'Can write to your repositories. Use a token with only the scopes you need.'
  },
  {
    id: 'git',
    title: 'Git',
    publisher: 'MCP reference servers',
    category: 'Code',
    description: 'Read, search and change a local Git repository.',
    docs: `${REFERENCE}/git`,
    connection: uvx('mcp-server-git', '--repository', '/path/to/repo'),
    access: 'none',
    requires: 'uv',
    caution: 'Can stage, commit and switch branches. Reference implementation.'
  },
  {
    id: 'd2',
    title: 'D2',
    publisher: 'i2y',
    category: 'Code',
    description:
      'Create and render D2 diagrams, the format atlas uses. Try the output in the playground.',
    docs: 'https://github.com/i2y/d2mcp',
    connection: { type: 'stdio', command: '/path/to/d2mcp', args: ['-transport=stdio'] },
    access: 'none',
    requires: 'Build the binary with Go',
    caution: 'Community project with no commits since July 2025.'
  },
  {
    id: 'cloudflare',
    title: 'Cloudflare API',
    publisher: 'Cloudflare',
    category: 'Operations',
    description: 'Manage Cloudflare services such as Workers, DNS and R2.',
    docs: 'https://github.com/cloudflare/mcp',
    connection: http('https://mcp.cloudflare.com/mcp'),
    access: 'sign-in',
    caution: 'Can change live infrastructure. Grant only the permissions you need.'
  },
  {
    id: 'grafana',
    title: 'Grafana',
    publisher: 'Grafana Labs',
    category: 'Operations',
    description: 'Query dashboards, metrics, logs and alerts.',
    docs: 'https://github.com/grafana/mcp-grafana',
    connection: {
      ...uvx('mcp-grafana'),
      env: {
        GRAFANA_URL: 'http://localhost:3000',
        GRAFANA_SERVICE_ACCOUNT_TOKEN: 'YOUR_SERVICE_ACCOUNT_TOKEN'
      }
    },
    access: 'token',
    requires: 'uv and a Grafana instance',
    caution: 'Use a Viewer service account unless you want the agent to make changes.'
  },
  {
    id: 'filesystem',
    title: 'Filesystem',
    publisher: 'MCP reference servers',
    category: 'Utilities',
    description: 'Read and write files inside the directories you allow.',
    docs: `${REFERENCE}/filesystem`,
    connection: npx('-y', '@modelcontextprotocol/server-filesystem', '/path/to/allowed/dir'),
    access: 'none',
    requires: 'Node.js',
    caution: 'Can overwrite files. Allow a narrow directory. Reference implementation.'
  },
  {
    id: 'memory',
    title: 'Memory',
    publisher: 'MCP reference servers',
    category: 'Utilities',
    description: 'Remember facts between sessions in a local knowledge graph.',
    docs: `${REFERENCE}/memory`,
    connection: npx('-y', '@modelcontextprotocol/server-memory'),
    access: 'none',
    requires: 'Node.js',
    caution: 'Reference implementation.'
  },
  {
    id: 'fetch',
    title: 'Fetch',
    publisher: 'MCP reference servers',
    category: 'Utilities',
    description: 'Fetch a web page and convert it to Markdown.',
    docs: `${REFERENCE}/fetch`,
    connection: uvx('mcp-server-fetch'),
    access: 'none',
    requires: 'uv',
    caution: 'Can reach addresses on your local network. Reference implementation.'
  }
];

const ENTRIES: CatalogEntry[] = [...instance.mcpServers, ...CATALOG];

export interface Catalog {
  servers: McpServer[];
  /** what policy kept back and why; for the owner only */
  withheld: { title: string; reason: string }[];
}

/** The catalog for the current viewer. */
export function mcpCatalog(): Catalog {
  const access = currentAccess();
  const out: Catalog = { servers: [], withheld: [] };
  for (const { project, writes = false, readOnlyConnection, ...server } of ENTRIES) {
    if (!project) {
      out.servers.push(server);
      continue;
    }
    const d = decide(
      { level: projectLevel(project), restricted: access.restricted },
      resourceFor(project),
      { writes, readOnlySetup: readOnlyConnection !== undefined }
    );
    if (!d.permit) {
      if (access.owner) out.withheld.push({ title: server.title, reason: d.reason });
    } else if (d.mode === 'read-only' && readOnlyConnection) {
      const { caution, ...rest } = server; // the caution is about the write tools
      out.servers.push({ ...rest, connection: readOnlyConnection, readOnly: true });
    } else out.servers.push(server);
  }
  return out;
}

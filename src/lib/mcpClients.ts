// MCP catalog entry types and the setup snippet for each supported client. Pure, so the browser can
// switch clients without a request. The entries themselves are server-only (server/mcpCatalog.ts).

export type McpConnection =
  | { type: 'stdio'; command: string; args: string[]; env?: Record<string, string> }
  | { type: 'http'; url: string; headers?: Record<string, string> };

export interface McpServer {
  id: string;
  title: string;
  publisher: string;
  category: 'Atlas' | 'Docs' | 'Browser' | 'Code' | 'Operations' | 'Utilities';
  description: string;
  docs: string;
  connection: McpConnection;
  /** What it takes to connect. */
  access: 'none' | 'sign-in' | 'token';
  /** Setup needed before the snippet works. */
  requires?: string;
  /** Risk worth knowing before installing. */
  caution?: string;
  /** Set when policy limits the viewer to the server's read-only setup, which `connection` then is. */
  readOnly?: boolean;
}

export const CLIENTS = [
  { id: 'claude', label: 'Claude Code', target: 'Run in a terminal' },
  { id: 'cursor', label: 'Cursor', target: 'Add to .cursor/mcp.json' },
  { id: 'vscode', label: 'VS Code', target: 'Add to .vscode/mcp.json' },
  { id: 'codex', label: 'Codex', target: 'Add to ~/.codex/config.toml' }
] as const;
export type ClientId = (typeof CLIENTS)[number]['id'];

/** Quote a POSIX shell word only when it needs it. */
export const shellQuote = (s: string) =>
  /^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replaceAll("'", `'\\''`)}'`;

const toml = (r: Record<string, string>) =>
  `{ ${Object.entries(r)
    .map(([k, v]) => `${JSON.stringify(k)} = ${JSON.stringify(v)}`)
    .join(', ')} }`;

export function snippet({ id, connection: c }: McpServer, client: ClientId): string {
  if (client === 'claude') {
    const words =
      c.type === 'http'
        ? [
            ...['--transport', 'http', id, c.url],
            ...Object.entries(c.headers ?? {}).flatMap(([k, v]) => ['--header', `${k}: ${v}`])
          ]
        : [
            id,
            ...Object.entries(c.env ?? {}).flatMap(([k, v]) => ['-e', `${k}=${v}`]),
            ...['--', c.command, ...c.args]
          ];
    return ['claude', 'mcp', 'add', ...words].map(shellQuote).join(' ');
  }
  if (client === 'codex') {
    const lines =
      c.type === 'http'
        ? [`url = ${JSON.stringify(c.url)}`, c.headers && `http_headers = ${toml(c.headers)}`]
        : [
            `command = ${JSON.stringify(c.command)}`,
            `args = [${c.args.map((a) => JSON.stringify(a)).join(', ')}]`,
            c.env && `env = ${toml(c.env)}`
          ];
    return [`[mcp_servers.${id}]`, ...lines.filter(Boolean)].join('\n');
  }
  const { type, ...rest } = c;
  return client === 'vscode'
    ? JSON.stringify({ servers: { [id]: { type, ...rest } } }, null, 2)
    : JSON.stringify({ mcpServers: { [id]: rest } }, null, 2);
}

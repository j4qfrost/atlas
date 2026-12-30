<script lang="ts">
  import type { Method, Operation } from '$lib/apiSpec';

  let { data } = $props();

  const operations = $derived(
    Object.entries(data.spec.paths).flatMap(([path, item]) =>
      (Object.entries(item) as [Method, Operation][]).map(([method, op]) => ({ path, method, op }))
    )
  );

  const register = 'claude mcp add atlas-explain -- node /path/to/atlas/scripts/explain-mcp.mjs';
  const config = JSON.stringify(
    {
      mcpServers: {
        'atlas-explain': { command: 'node', args: ['/path/to/atlas/scripts/explain-mcp.mjs'] }
      }
    },
    null,
    2
  );
  const example = JSON.stringify(
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'diagram_nodes', arguments: { project: 'atlas' } }
    },
    null,
    2
  );
</script>

<svelte:head><title>atlas — API</title></svelte:head>

<h1>API</h1>
<p class="lede">{data.spec.info.description}</p>
<p>
  <a href="/openapi.json" data-sveltekit-reload>OpenAPI 3.1 document</a> · <a href="#mcp">MCP usage</a>
</p>

<h2>HTTP endpoints</h2>
{#each data.spec.tags as tag}
  <h3>{tag.name} <span class="muted">{tag.description}</span></h3>
  {#each operations.filter((o) => o.op.tags.includes(tag.name)) as { path, method, op }}
    <details>
      <summary><span class="method">{method.toUpperCase()}</span> <code>{path}</code> {op.summary}</summary>
      {#if op.description}<p>{op.description}</p>{/if}
      {#if op.parameters}
        <h4>Parameters</h4>
        <ul>
          {#each op.parameters as p}
            <li>
              <code>{p.name}</code> ({p.in}{p.required ? '' : ', optional'}){p.description
                ? `: ${p.description}`
                : ''}
            </li>
          {/each}
        </ul>
      {/if}
      {#if op.requestBody}
        <h4>Request body</h4>
        <pre>{JSON.stringify(op.requestBody.content['application/json'].schema, null, 2)}</pre>
      {/if}
      <h4>Responses</h4>
      <ul>
        {#each Object.entries(op.responses) as [status, r]}
          <li>
            <code>{status}</code> {r.description}{r.content ? ` (${Object.keys(r.content)[0]})` : ''}
          </li>
        {/each}
      </ul>
    </details>
  {/each}
{/each}

<h2 id="mcp">MCP usage</h2>
<p>
  <code>atlas-explain</code> is a local <strong>stdio</strong> MCP server that reads the diagrams in
  an atlas checkout. It is not served by this site: there is no remote <code>/mcp</code> endpoint.
</p>
<p>You need a checkout of atlas and Node. Register it with Claude Code:</p>
<pre>{register}</pre>
<p>Or add it to another MCP client's configuration:</p>
<pre>{config}</pre>

<h3>Tools</h3>
{#each data.tools as tool}
  <details>
    <summary><code>{tool.name}</code></summary>
    <p>{tool.description}</p>
    <ul>
      {#each Object.entries(tool.inputSchema.properties) as [name, p]}
        <li>
          <code>{name}</code>{tool.inputSchema.required.includes(name) ? '' : ' (optional)'}
          {'description' in p ? `: ${p.description}` : ''}
          {'default' in p ? ` (default ${p.default})` : ''}
        </li>
      {/each}
    </ul>
  </details>
{/each}

<h3>Example</h3>
<p>Ask your agent “which atlas diagram nodes have no explanatory context?”, which calls:</p>
<pre>{example}</pre>
<p>
  <code>diagram_node_explain</code> also needs a local Ollama. Set <code>OLLAMA_URL</code> and
  <code>ATLAS_EXPLAIN_MODEL</code> to override the defaults.
</p>

<style>
  h1 {
    margin-bottom: 0.3rem;
  }
  .lede,
  .muted {
    color: var(--muted);
  }
  h3 .muted {
    font-weight: 400;
    font-size: 0.85rem;
  }
  h4 {
    margin: 0.6rem 0 0.2rem;
  }
  details {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 0.6rem 0.9rem;
    margin: 0.4rem 0;
    overflow-wrap: anywhere;
  }
  summary {
    cursor: pointer;
  }
  .method {
    display: inline-block;
    min-width: 3.6rem;
    color: var(--accent);
    font-size: 0.75rem;
    font-weight: 700;
  }
  pre {
    background: var(--panel-2);
    border-radius: var(--radius);
    padding: 0.8rem;
    overflow-x: auto;
    font-size: 0.82rem;
  }
</style>

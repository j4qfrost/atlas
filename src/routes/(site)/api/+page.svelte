<script lang="ts">
  import { page } from '$app/stores';
  import type { Method, Operation } from '$lib/apiSpec';
  import ApiRequest from '$lib/components/ApiRequest.svelte';
  import CopyButton from '$lib/components/CopyButton.svelte';
  import McpCatalog from '$lib/components/McpCatalog.svelte';
  import { isTryable } from '$lib/apiRequest';
  import { snippet } from '$lib/mcpClients';

  let { data } = $props();

  const slug = (method: string, path: string) =>
    `${method}-${path.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '')}`;
  const operations = $derived(
    Object.entries(data.spec.paths).flatMap(([path, item]) =>
      (Object.entries(item) as [Method, Operation][]).map(([method, op]) => ({
        path,
        method,
        op,
        id: slug(method, path)
      }))
    )
  );

  let query = $state('');
  let open = $state<Record<string, boolean>>({});
  const shown = $derived(
    operations.filter((o) =>
      `${o.method} ${o.path} ${o.op.summary}`.toLowerCase().includes(query.trim().toLowerCase())
    )
  );
  const allOpen = $derived(shown.length > 0 && shown.every((o) => open[o.id]));
  function toggleAll() {
    const next = !allOpen;
    for (const o of shown) open[o.id] = next;
  }
  // a link to one endpoint opens it
  $effect(() => {
    const id = $page.url.hash.slice(1);
    if (operations.some((o) => o.id === id)) open[id] = true;
  });

  const specUrl = $derived(`${$page.url.origin}/openapi.json`);
  const atlas = $derived(data.catalog.servers.find((s) => s.id === 'atlas-explain'));
  const register = $derived(atlas ? snippet(atlas, 'claude') : '');
</script>

<svelte:head><title>atlas — API</title></svelte:head>

<h1>API &amp; MCP</h1>
<p class="lede">Query atlas over HTTP, or find an MCP server to connect to your coding agent.</p>
<nav class="bar" aria-label="On this page">
  <a class="btn" href="#endpoints">HTTP endpoints</a>
  <a class="btn" href="#catalog">MCP catalog</a>
  <a class="btn" href="#atlas-explain">Atlas MCP server</a>
</nav>

<h2 id="endpoints">HTTP endpoints</h2>
<p class="lede">{data.spec.info.description}</p>
<div class="bar">
  <a class="btn" href="/openapi.json" data-sveltekit-reload>Open OpenAPI spec</a>
  <a class="btn" href="/openapi.json" download="atlas-openapi.json">Download</a>
  <CopyButton text={specUrl} label="Copy spec URL" />
</div>
<div class="bar">
  <input type="search" bind:value={query} placeholder="Filter endpoints…" aria-label="Filter endpoints" />
  <button class="btn" type="button" onclick={toggleAll} disabled={!shown.length}>
    {allOpen ? 'Collapse all' : 'Expand all'}
  </button>
</div>

{#each data.spec.tags as tag}
  {@const group = shown.filter((o) => o.op.tags.includes(tag.name))}
  {#if group.length}
    <h3>{tag.name} <span class="muted">{tag.description}</span></h3>
    {#each group as { path, method, op, id } (id)}
      <details class="card" {id} bind:open={open[id]}>
        <summary>
          <span class="method {method}">{method.toUpperCase()}</span>
          <code>{path}</code>
          <span>{op.summary}</span>
          {#if isTryable(method, path)}<span class="tag accent">Try it</span>{/if}
        </summary>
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
        {#if tag.name !== 'Studio'}<ApiRequest {path} {method} {op} />{/if}
        {#if op.requestBody}
          <h4>Request body schema</h4>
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
        <a class="muted" href="#{id}">Link to this endpoint</a>
      </details>
    {/each}
  {/if}
{/each}
{#if !shown.length}
  <p>No endpoints match. <button class="btn" type="button" onclick={() => (query = '')}>Clear filter</button></p>
{/if}

<h2 id="catalog">MCP server catalog</h2>
<p class="lede">
  MCP servers give a coding agent extra tools. Pick your client, then copy the setup. Replace any
  <code>/path/to</code> or <code>YOUR_</code> value first. Third-party servers are run by their
  publishers, not atlas: listing one here is not a security review.
</p>
<McpCatalog servers={data.catalog.servers} />
{#if data.catalog.withheld.length}
  <p class="muted">
    Withheld by policy (only you see this): {data.catalog.withheld
      .map((w) => `${w.title}: ${w.reason}`)
      .join('; ')}.
  </p>
{/if}
<p class="muted">
  Looking for something else? Browse the
  <a href="https://registry.modelcontextprotocol.io/" target="_blank" rel="noopener noreferrer">official MCP Registry ↗</a>.
</p>

<h2 id="atlas-explain">Atlas MCP server</h2>
<p>
  <code>atlas-explain</code> runs on your machine and reads the diagrams in an atlas checkout. This
  site has no remote <code>/mcp</code> endpoint.
</p>
<ol>
  <li>
    Clone <a href="https://git.legionofweird.dev/j4qfrost/atlas" target="_blank" rel="noopener noreferrer">the atlas repo ↗</a>
    and install Node.js 26 or newer.
  </li>
  <li>
    Register it with Claude Code (other clients are in the <a href="#catalog">catalog</a>):
    <div class="code"><pre>{register}</pre><CopyButton text={register} what="command" /></div>
  </li>
  <li>Ask your agent: “Which atlas diagram nodes have no explanatory context?”</li>
</ol>

<h3>Tools</h3>
{#each data.tools as tool}
  <details class="card">
    <summary><code>{tool.name}</code></summary>
    <p>{tool.description}</p>
    <ul>
      {#each Object.entries(tool.inputSchema.properties) as [name, p]}
        <li>
          <code>{name}</code>{tool.inputSchema.required.includes(name) ? '' : ' (optional)'}{'description' in p
            ? `: ${p.description}`
            : ''}{'default' in p ? ` (default ${p.default})` : ''}
        </li>
      {/each}
    </ul>
  </details>
{/each}
<p class="muted">
  <code>diagram_node_explain</code> also needs a local Ollama. Set <code>OLLAMA_URL</code> and
  <code>ATLAS_EXPLAIN_MODEL</code> to override the defaults.
</p>

<style>
  h1 {
    margin-bottom: 0.3rem;
  }
  h2 {
    margin-top: 2.2rem;
  }
  h2,
  details {
    scroll-margin-top: 1rem;
  }
  .lede,
  .muted {
    color: var(--muted);
  }
  .lede {
    max-width: 75ch;
  }
  .muted {
    font-size: 0.85rem;
    font-weight: 400;
  }
  h4 {
    margin: 0.8rem 0 0.2rem;
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem;
    margin: 0.6rem 0;
  }
  .bar input {
    flex: 1 1 14rem;
    min-width: 0;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 0.5rem 0.7rem;
    color: var(--text);
    font: inherit;
  }
  a.btn:hover {
    text-decoration: none;
  }
  .card {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 0.6rem 0.9rem;
    margin: 0.4rem 0;
    overflow-wrap: anywhere;
  }
  .card:target {
    border-color: var(--accent);
  }
  summary {
    cursor: pointer;
  }
  .method {
    display: inline-block;
    min-width: 3.6rem;
    font-size: 0.75rem;
    font-weight: 700;
    color: var(--accent);
  }
  .method.post,
  .method.put {
    color: var(--warn);
  }
  .method.delete {
    color: var(--bad);
  }
  pre,
  :global(.code pre) {
    background: var(--panel-2);
    border-radius: 8px;
    padding: 0.8rem;
    overflow: auto;
    font-size: 0.82rem;
    margin: 0;
  }
  :global(.code) {
    display: flex;
    align-items: start;
    gap: 0.5rem;
    margin: 0.4rem 0;
  }
  :global(.code pre) {
    flex: 1;
    min-width: 0;
  }
</style>

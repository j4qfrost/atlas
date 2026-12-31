<script lang="ts">
  import { CLIENTS, type ClientId, type McpServer, snippet } from '$lib/mcpClients';
  import CopyButton from './CopyButton.svelte';

  let { servers }: { servers: McpServer[] } = $props();

  let query = $state('');
  let category = $state('All');
  let client = $state<ClientId>('claude');

  const ACCESS = { none: 'No account', 'sign-in': 'Sign-in', token: 'Token' };
  const categories = $derived(['All', ...new Set(servers.map((s) => s.category))]);
  const target = $derived(CLIENTS.find((c) => c.id === client)?.target);
  const shown = $derived(
    servers.filter(
      (s) =>
        (category === 'All' || s.category === category) &&
        `${s.title} ${s.publisher} ${s.category} ${s.description}`
          .toLowerCase()
          .includes(query.trim().toLowerCase())
    )
  );
  function reset() {
    query = '';
    category = 'All';
  }
</script>

<div class="controls">
  <input type="search" bind:value={query} placeholder="Search MCP servers…" aria-label="Search MCP servers" />
  <label>
    Setup for
    <select bind:value={client}>
      {#each CLIENTS as c}<option value={c.id}>{c.label}</option>{/each}
    </select>
  </label>
</div>
<div class="chips" role="group" aria-label="Category">
  {#each categories as c}
    <button class="btn" type="button" aria-pressed={category === c} onclick={() => (category = c)}>{c}</button>
  {/each}
</div>
<p class="count" aria-live="polite">{shown.length} of {servers.length} servers</p>

<div class="grid">
  {#each shown as s (s.id)}
    {@const code = snippet(s, client)}
    <article>
      <div class="head">
        <h4>{s.title}</h4>
        <span class="by">{s.publisher}</span>
      </div>
      <p>{s.description}</p>
      <div>
        <span class="tag">{s.connection.type === 'http' ? 'Hosted' : 'Runs locally'}</span>
        <span class="tag" class:accent={s.access !== 'none'}>{ACCESS[s.access]}</span>
        {#if s.readOnly}<span class="tag" title="This project's agent policy allows reading only">Read-only setup</span>{/if}
      </div>
      {#if s.requires}<p class="note">Needs: {s.requires}</p>{/if}
      {#if s.caution}<p class="note caution">⚠ {s.caution}</p>{/if}
      <details>
        <summary>Show setup</summary>
        <p class="note">{target}</p>
        <pre>{code}</pre>
      </details>
      <div class="actions">
        <CopyButton text={code} label="Copy setup" what={`for ${s.title}`} />
        {#if s.docs.startsWith('/')}
          <a href={s.docs}>Docs</a>
        {:else}
          <a href={s.docs} target="_blank" rel="noopener noreferrer">Docs ↗</a>
        {/if}
      </div>
    </article>
  {:else}
    <p>No servers match. <button class="btn" type="button" onclick={reset}>Clear filters</button></p>
  {/each}
</div>

<style>
  .controls,
  .chips,
  .actions,
  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem;
  }
  .controls {
    margin-bottom: 0.6rem;
  }
  input,
  select {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 0.5rem 0.7rem;
    color: var(--text);
    font: inherit;
  }
  input {
    flex: 1 1 14rem;
    min-width: 0;
  }
  .controls label,
  .by,
  .count,
  .note {
    color: var(--muted);
    font-size: 0.82rem;
  }
  .chips .btn {
    font-size: 0.82rem;
    padding: 0.25rem 0.7rem;
    border-radius: 999px;
  }
  .chips .btn[aria-pressed='true'] {
    border-color: var(--accent);
    color: var(--accent);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 20rem), 1fr));
    gap: 0.8rem;
  }
  article {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    min-width: 0;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 0.9rem 1rem;
  }
  article p,
  h4 {
    margin: 0;
  }
  .caution {
    color: var(--warn);
  }
  summary {
    cursor: pointer;
    font-size: 0.85rem;
  }
  pre {
    background: var(--panel-2);
    border-radius: 8px;
    padding: 0.7rem;
    overflow-x: auto;
    font-size: 0.78rem;
  }
  .actions {
    margin-top: auto;
    justify-content: space-between;
  }
</style>

<script lang="ts">
  interface Props {
    query: string;
    semantic?: boolean;
    onsemantic?: (q: string) => void;
    busy?: boolean;
  }
  let {
    query = $bindable(),
    semantic = $bindable(false),
    onsemantic,
    busy = false
  }: Props = $props();

  function submit(e: Event) {
    e.preventDefault();
    if (semantic && onsemantic) onsemantic(query);
  }
</script>

<form class="search" onsubmit={submit}>
  <input
    type="search"
    bind:value={query}
    placeholder={semantic ? 'Describe what you are looking for…' : 'Filter by name, blurb, domain…'}
    aria-label="search projects"
  />
  <label class="toggle" title="Rank by meaning using local embeddings (Ollama)">
    <input type="checkbox" bind:checked={semantic} />
    semantic
  </label>
  {#if semantic}
    <button class="btn" type="submit" disabled={busy}>{busy ? '…' : 'Search'}</button>
  {/if}
</form>

<style>
  .search {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    margin-bottom: 1rem;
  }
  input[type='search'] {
    flex: 1;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 0.6rem 0.8rem;
    color: var(--text);
    font: inherit;
  }
  input[type='search']:focus {
    outline: none;
    border-color: var(--accent-dim);
  }
  .toggle {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    color: var(--muted);
    font-size: 0.85rem;
    white-space: nowrap;
  }
</style>

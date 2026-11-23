<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/stores';
  import Diagram from '$lib/components/Diagram.svelte';

  let { data } = $props();

  // group by project, preserving manifest order (already project/name sorted)
  const byProject = $derived(
    data.diagrams.reduce<Record<string, typeof data.diagrams>>((acc, d) => {
      (acc[d.project] ??= []).push(d);
      return acc;
    }, {})
  );

  // ?new=<project> (from a project page's "+ new diagram") preselects the picker
  // svelte-ignore state_referenced_locally — initial value only; the picker owns it after
  let newProject = $state(data.projects.includes($page.url.searchParams.get('new') ?? '') ? ($page.url.searchParams.get('new') as string) : '');
  let newName = $state('');
  const nameOk = $derived(/^[a-z0-9][a-z0-9-]{0,79}$/.test(newName));
</script>

<svelte:head><title>atlas — diagrams</title></svelte:head>

<h1>Diagrams</h1>
<p class="lede">Architecture diagrams across the portfolio, written in <a href="https://d2lang.com" target="_blank" rel="noreferrer">D2</a>.</p>

{#if data.editable}
  <form
    class="new"
    onsubmit={(e) => {
      e.preventDefault();
      if (newProject && nameOk) goto(`/diagrams/${newProject}/${newName}/edit`);
    }}
  >
    <strong>New diagram</strong>
    <select bind:value={newProject} aria-label="project">
      <option value="" disabled>project…</option>
      {#each data.projects as p}<option value={p}>{p}</option>{/each}
    </select>
    <input bind:value={newName} placeholder="name (kebab-case)" aria-label="diagram name" />
    <button class="btn" type="submit" disabled={!newProject || !nameOk}>Open editor</button>
    <span class="hint">dev-only — saves to <code>diagrams/&lt;project&gt;/&lt;name&gt;.d2</code></span>
  </form>
{/if}

{#if data.diagrams.length === 0}
  <p class="muted">No diagrams yet.</p>
{/if}

{#each Object.entries(byProject) as [project, list]}
  <section>
    <h2><a href="/project/{project}">{project}</a></h2>
    <div class="grid">
      {#each list as d (d.name)}
        <Diagram {...d} editable={data.editable} />
      {/each}
    </div>
  </section>
{/each}

<style>
  h1 {
    margin-bottom: 0.2rem;
  }
  .lede,
  .muted,
  .hint {
    color: var(--muted);
  }
  .hint {
    font-size: 0.8rem;
  }
  h2 {
    font-size: 1rem;
    margin: 2rem 0 0.7rem;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(420px, 1fr));
    gap: 1.2rem;
  }
  .new {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem;
    padding: 0.8rem 1rem;
    margin: 1rem 0;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }
  select,
  input {
    background: var(--panel-2);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 0.3rem 0.5rem;
  }
  @media (max-width: 520px) {
    .grid {
      grid-template-columns: 1fr;
    }
  }
</style>

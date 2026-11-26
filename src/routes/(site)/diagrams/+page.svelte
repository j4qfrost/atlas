<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/stores';
  import Diagram from '$lib/components/Diagram.svelte';
  import type { Diagram as Base } from '$lib/server/diagrams';
  type D = Base & { editable: boolean };

  let { data } = $props();

  let q = $state('');
  const match = (d: D) => {
    const s = q.trim().toLowerCase();
    if (!s) return true;
    return [d.title, d.caption, d.project, d.name, ...(d.links ?? [])].some((x) =>
      x?.toLowerCase().includes(s)
    );
  };

  const groupBy = (list: D[]) =>
    list.reduce<Record<string, D[]>>((acc, d) => {
      (acc[d.project] ??= []).push(d);
      return acc;
    }, {});

  const nsKeys = $derived(Object.keys(data.namespaces));
  const filtered = $derived(data.diagrams.filter(match));
  const nsDiagrams = $derived(
    nsKeys.map((k) => ({ key: k, label: data.namespaces[k], list: filtered.filter((d) => d.project === k) }))
  );
  const projectGroups = $derived(groupBy(filtered.filter((d) => !nsKeys.includes(d.project))));
  const projectCount = $derived(Object.keys(projectGroups).length);

  // ?new=<owner> (from a project page's "+ new diagram") preselects the picker
  // svelte-ignore state_referenced_locally — initial value only; the picker owns it after
  const pre = $page.url.searchParams.get('new') ?? '';
  // svelte-ignore state_referenced_locally
  let newOwner = $state(data.owners.some((o) => o.value === pre) ? pre : '');
  let newName = $state('');
  const nameOk = $derived(/^[a-z0-9][a-z0-9-]{0,79}$/.test(newName));
</script>

<svelte:head><title>atlas — diagrams</title></svelte:head>

<h1>Diagrams</h1>
<p class="lede">
  Architecture, cross-project maps, and planning for what's next — written in
  <a href="https://d2lang.com" target="_blank" rel="noreferrer">D2</a>. Open one to zoom and click
  through nodes to their Forgejo / GitHub repos.
</p>

<div class="bar">
  <input class="search" bind:value={q} placeholder="Filter diagrams, projects, links…" aria-label="filter diagrams" />
  <span class="count">{filtered.length} diagram{filtered.length === 1 ? '' : 's'}</span>
</div>

{#if data.editable}
  <form
    class="new"
    onsubmit={(e) => {
      e.preventDefault();
      if (newOwner && nameOk) goto(`/studio?d=${newOwner}/${newName}`);
    }}
  >
    <strong>New diagram</strong>
    <select bind:value={newOwner} aria-label="project or namespace">
      <option value="" disabled>where…</option>
      <optgroup label="Namespaces">
        {#each data.owners.filter((o) => nsKeys.includes(o.value)) as o}<option value={o.value}>{o.label}</option>{/each}
      </optgroup>
      <optgroup label="Projects">
        {#each data.owners.filter((o) => !nsKeys.includes(o.value)) as o}<option value={o.value}>{o.label}</option>{/each}
      </optgroup>
    </select>
    <input bind:value={newName} placeholder="name (kebab-case)" aria-label="diagram name" />
    <button class="btn" type="submit" disabled={!newOwner || !nameOk}>Open editor</button>
  </form>
{/if}

{#each nsDiagrams as ns (ns.key)}
  {#if ns.list.length || (data.owners.some((o) => o.value === ns.key) && !q)}
    <section>
      <h2>{ns.label}</h2>
      {#if ns.list.length}
        <div class="grid">
          {#each ns.list as d (d.name)}<Diagram {...d} editable={d.editable} />{/each}
        </div>
      {:else}
        <p class="muted">
          Nothing here yet — <a href="/diagrams?new={ns.key}">start one</a>.
        </p>
      {/if}
    </section>
  {/if}
{/each}

{#if projectCount}
  <section>
    <h2>Projects <span class="muted">({projectCount})</span></h2>
    {#each Object.entries(projectGroups) as [project, list] (project)}
      <h3><a href="/project/{project}">{project}</a></h3>
      <div class="grid">
        {#each list as d (d.name)}<Diagram {...d} editable={d.editable} />{/each}
      </div>
    {/each}
  </section>
{/if}

{#if filtered.length === 0}
  <p class="muted">{q ? 'No diagrams match.' : 'No diagrams yet.'}</p>
{/if}

<style>
  h1 {
    margin-bottom: 0.2rem;
  }
  .lede,
  .muted,
  .count {
    color: var(--muted);
  }
  .bar {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    margin: 1rem 0;
  }
  .search {
    flex: 1;
    max-width: 420px;
  }
  h2 {
    font-size: 1.05rem;
    margin: 2.2rem 0 0.8rem;
  }
  h3 {
    font-size: 0.9rem;
    margin: 1.4rem 0 0.6rem;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(380px, 1fr));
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
    padding: 0.35rem 0.55rem;
  }
  @media (max-width: 520px) {
    .grid {
      grid-template-columns: 1fr;
    }
  }
</style>

<script lang="ts">
  import FacetSidebar from '$lib/components/FacetSidebar.svelte';
  import ProjectCard from '$lib/components/ProjectCard.svelte';
  import SearchBar from '$lib/components/SearchBar.svelte';
  import SocialHead from '$lib/components/SocialHead.svelte';
  import { emptyFacets, filterProjects } from '$lib/filter';
  import { searchProjects } from '$lib/api';
  import type { ProjectRecord } from '$lib/types';

  let { data } = $props();

  let facets = $state(emptyFacets());
  let query = $state('');
  let semantic = $state(false);
  let busy = $state(false);
  // When a semantic search runs, this holds the ranked name order; cleared on any facet/text edit.
  let semanticOrder = $state<string[] | null>(null);
  let semanticNote = $state('');

  const byName = $derived(new Map(data.projects.map((p: ProjectRecord) => [p.name, p])));

  // Facet + text filtering is always applied client-side over the loaded set.
  const filtered = $derived.by(() => {
    if (semanticOrder) {
      // Honor the semantic ranking, then apply any active facets on top.
      const ranked = semanticOrder
        .map((n) => byName.get(n))
        .filter((p): p is ProjectRecord => Boolean(p));
      return filterProjects(ranked, facets, '');
    }
    return filterProjects(data.projects, facets, query);
  });

  async function runSemantic(q: string) {
    if (!q.trim()) {
      semanticOrder = null;
      return;
    }
    busy = true;
    semanticNote = '';
    try {
      const res = await searchProjects(q);
      semanticOrder = res.hits.map((h) => h.name);
      semanticNote =
        res.mode === 'semantic'
          ? 'ranked by meaning (Ollama embeddings)'
          : 'Ollama offline — fell back to text match';
    } catch (e) {
      semanticNote = `search failed: ${(e as Error).message}`;
      semanticOrder = null;
    } finally {
      busy = false;
    }
  }

  // Editing the text box (in non-semantic mode) or toggling semantic off drops any ranking.
  $effect(() => {
    void query;
    void facets;
    if (!semantic) semanticOrder = null;
  });
</script>

<svelte:head><title>atlas — projects</title></svelte:head>
<SocialHead
  title="atlas — a map of ~/Projects"
  description="A browsable front door to every project: faceted + semantic search, related works, and live repo/CI status."
/>

<SearchBar bind:query bind:semantic onsemantic={runSemantic} {busy} />
{#if semanticNote}
  <p class="note">{semanticNote} · <button class="link" onclick={() => (semanticOrder = null)}>reset</button></p>
{/if}

<div class="grid-layout">
  <FacetSidebar
    counts={data.counts}
    bind:facets
    total={data.projects.length}
    shown={filtered.length}
  />
  <section class="cards">
    {#if filtered.length === 0}
      <p class="empty">No projects match. Try clearing filters.</p>
    {:else}
      <div class="cards-grid">
        {#each filtered as project (project.name)}
          <ProjectCard {project} />
        {/each}
      </div>
    {/if}
  </section>
</div>

<style>
  .grid-layout {
    display: grid;
    grid-template-columns: 220px 1fr;
    gap: 2rem;
    align-items: start;
  }
  .cards-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
    gap: 1rem;
  }
  .empty {
    color: var(--muted);
  }
  .note {
    color: var(--muted);
    font-size: 0.82rem;
    margin: -0.5rem 0 1rem;
  }
  .link {
    background: none;
    border: none;
    color: var(--accent);
    cursor: pointer;
    font: inherit;
    padding: 0;
  }
  @media (max-width: 760px) {
    .grid-layout {
      grid-template-columns: 1fr;
    }
  }
</style>

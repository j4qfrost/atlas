<script lang="ts">
  import type { ResolvedNeighbor } from '$lib/views';

  let { neighbors }: { neighbors: ResolvedNeighbor[] } = $props();
</script>

<ul class="related">
  {#each neighbors as n}
    <li class:absent={!n.present}>
      <div class="row">
        {#if n.present}
          <a href="/project/{n.name}">{n.name}</a>
        {:else}
          <span class="name">{n.name}</span>
        {/if}
        {#if n.hand_related}<span class="star" title="hand-picked sibling">★</span>{/if}
        <span class="score" title="cosine similarity of blurb embeddings (0–1; higher = more semantically similar)">{n.score.toFixed(2)}</span>
      </div>
      {#if n.stack || n.tag_overlap.length}
        <div class="sub">
          {#if n.stack}<span class="tag">{n.stack}</span>{/if}
          {#each n.tag_overlap as t}<span class="tag overlap">{t}</span>{/each}
        </div>
      {/if}
    </li>
  {/each}
</ul>

<style>
  .related {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }
  .name {
    color: var(--muted);
  }
  .star {
    color: var(--warn);
    font-size: 0.8rem;
  }
  .score {
    margin-left: auto;
    color: var(--muted);
    font-size: 0.78rem;
  }
  .sub {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
    margin-top: 0.25rem;
  }
  .overlap {
    color: var(--accent);
    border-color: var(--accent-dim);
  }
  .absent {
    opacity: 0.5;
  }
</style>

<script lang="ts">
  import { FACET_AXES, FACET_LABELS } from '$lib/filter';
  import type { Facets, FacetCounts } from '$lib/types';

  interface Props {
    counts: FacetCounts;
    facets: Facets;
    total: number;
    shown: number;
  }
  let { counts, facets = $bindable(), total, shown }: Props = $props();

  function toggle(axis: keyof Facets, value: string) {
    const cur = facets[axis];
    facets[axis] = cur.includes(value) ? cur.filter((v) => v !== value) : [...cur, value];
  }

  const activeCount = $derived(FACET_AXES.reduce((n, a) => n + facets[a].length, 0));

  function clearAll() {
    for (const axis of FACET_AXES) facets[axis] = [];
  }

  function sortedValues(axis: keyof Facets): [string, number][] {
    return Object.entries(counts[axis]).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }
</script>

<aside class="facets">
  <div class="summary">
    <strong>{shown}</strong> / {total} projects
    {#if activeCount > 0}
      <button class="clear" onclick={clearAll}>clear ({activeCount})</button>
    {/if}
  </div>
  {#each FACET_AXES as axis}
    {@const values = sortedValues(axis)}
    {#if values.length > 0}
      <section>
        <h3>{FACET_LABELS[axis]}</h3>
        <ul>
          {#each values as [value, count]}
            <li>
              <label>
                <input
                  type="checkbox"
                  checked={facets[axis].includes(value)}
                  onchange={() => toggle(axis, value)}
                />
                <span class="val">{value}</span>
                <span class="cnt">{count}</span>
              </label>
            </li>
          {/each}
        </ul>
      </section>
    {/if}
  {/each}
</aside>

<style>
  .facets {
    font-size: 0.85rem;
  }
  .summary {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 1rem;
    color: var(--muted);
  }
  .clear {
    margin-left: auto;
    background: none;
    border: 1px solid var(--border);
    color: var(--muted);
    border-radius: 6px;
    padding: 0.15rem 0.5rem;
    cursor: pointer;
    font: inherit;
    font-size: 0.78rem;
  }
  .clear:hover {
    color: var(--text);
    border-color: var(--accent-dim);
  }
  section {
    margin-bottom: 1rem;
  }
  h3 {
    margin: 0 0 0.4rem;
    font-size: 0.7rem;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--muted);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  li label {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    padding: 0.12rem 0;
    cursor: pointer;
  }
  .val {
    flex: 1;
  }
  .cnt {
    color: var(--muted);
    font-size: 0.78rem;
  }
</style>

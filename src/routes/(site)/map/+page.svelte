<script lang="ts">
  let { data } = $props();
  const map = $derived(data.map);

  // 8 hues for the 8 k-means groups, picked to separate on the dark panel
  const PALETTE = ['#6ea8fe', '#4ade80', '#fbbf24', '#f472b6', '#a78bfa', '#2dd4bf', '#fb923c', '#f87171'];
  const color = (g: string | null) => {
    const i = g ? map.groups.indexOf(g) : -1;
    return i < 0 ? '#98a0b8' : PALETTE[i % PALETTE.length];
  };
  const byName = $derived(new Map(map.nodes.map((n) => [n.name, n])));
  const radius = (degree: number) => 6 + Math.min(8, Math.sqrt(degree) * 2.2);

  let hover = $state<string | null>(null);
  let pinnedGroup = $state<string | null>(null);
  const lit = $derived.by(() => {
    if (!hover) return null;
    const s = new Set([hover]);
    for (const e of map.edges) {
      if (e.a === hover) s.add(e.b);
      if (e.b === hover) s.add(e.a);
    }
    return s;
  });
  const dim = (name: string, group: string | null) =>
    (lit !== null && !lit.has(name)) || (pinnedGroup !== null && group !== pinnedGroup);
</script>

<svelte:head><title>atlas — map</title></svelte:head>

<h1>Project map</h1>
<p class="lede">
  Every project here and how they relate: solid lines are hand-picked siblings, faint ones join
  projects whose descriptions embed close together. Colour is the orchestration group; bigger
  dots have more connections. Hover to trace a project's links, click to open it.
</p>

<div class="legend" role="group" aria-label="filter by group">
  {#each map.groups as g}
    <button
      type="button"
      class:on={pinnedGroup === g}
      aria-pressed={pinnedGroup === g}
      onclick={() => (pinnedGroup = pinnedGroup === g ? null : g)}
    >
      <span class="dot" style="background:{color(g)}"></span>{g}
    </button>
  {/each}
</div>

{#if map.nodes.length === 0}
  <p class="lede">Nothing to map in this view yet.</p>
{:else}
  <div class="stage">
    <svg viewBox="0 0 {map.width} {map.height}" role="img" aria-label="related-works map of {map.nodes.length} projects">
      <g class="edges">
        {#each map.edges as e (e.a + '|' + e.b)}
          {@const a = byName.get(e.a)}
          {@const b = byName.get(e.b)}
          {#if a && b}
            <line
              x1={a.x} y1={a.y} x2={b.x} y2={b.y}
              class:hand={e.hand}
              class:dim={dim(a.name, a.group) && dim(b.name, b.group)}
              class:lit={hover !== null && (e.a === hover || e.b === hover)}
            />
          {/if}
        {/each}
      </g>
      <g class="nodes">
        {#each map.nodes as n (n.name)}
          <a
            href="/project/{n.name}"
            class:dim={dim(n.name, n.group)}
            onmouseenter={() => (hover = n.name)}
            onmouseleave={() => (hover = null)}
            onfocus={() => (hover = n.name)}
            onblur={() => (hover = null)}
          >
            <title>{n.name} — {n.stack} {n.kind} · {n.status}{n.group ? ` · ${n.group}` : ''}</title>
            <circle cx={n.x} cy={n.y} r={radius(n.degree)} fill={color(n.group)} />
            <text x={n.x} y={n.y - radius(n.degree) - 5}>{n.name}</text>
          </a>
        {/each}
      </g>
    </svg>
  </div>
{/if}

<p class="hint">
  Built live from the same metadata as the project pages; the groups come from <a href="/groups">k-means over the
  project blurbs</a>.
</p>

<style>
  h1 {
    margin: 0 0 0.3rem;
  }
  .lede,
  .hint {
    color: var(--muted);
    margin: 0 0 0.8rem;
  }
  .hint {
    font-size: 0.85rem;
    margin-top: 0.8rem;
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    margin-bottom: 0.8rem;
  }
  .legend button {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    background: var(--panel);
    color: var(--muted);
    border: 1px solid var(--border);
    border-radius: 999px;
    padding: 0.2rem 0.65rem;
    font: inherit;
    font-size: 0.8rem;
    cursor: pointer;
  }
  .legend button.on {
    color: var(--text);
    border-color: var(--accent);
  }
  .dot {
    width: 0.6rem;
    height: 0.6rem;
    border-radius: 50%;
  }
  .stage {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    overflow: hidden;
  }
  svg {
    display: block;
    width: 100%;
    height: auto;
  }
  line {
    stroke: var(--muted);
    stroke-opacity: 0.18;
    stroke-width: 1;
    transition: stroke-opacity 0.15s;
  }
  line.hand {
    stroke-opacity: 0.45;
    stroke-width: 1.5;
  }
  line.lit {
    stroke: var(--accent);
    stroke-opacity: 0.9;
  }
  line.dim {
    stroke-opacity: 0.05;
  }
  .nodes a {
    transition: opacity 0.15s;
  }
  .nodes a.dim {
    opacity: 0.2;
  }
  circle {
    stroke: var(--bg);
    stroke-width: 2;
  }
  .nodes a:focus-visible circle,
  .nodes a:hover circle {
    stroke: var(--text);
  }
  text {
    fill: var(--text);
    font-size: 12px;
    text-anchor: middle;
    pointer-events: none;
    paint-order: stroke;
    stroke: var(--panel);
    stroke-width: 3px;
  }
</style>

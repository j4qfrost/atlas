<script lang="ts">
  let { data } = $props();
</script>

<svelte:head><title>atlas — groups</title></svelte:head>

<h1>Orchestration groups</h1>
<p class="lede">
  Embedding-derived k-means clusters over the portfolio. Useful for seeding
  <code>moot</code> councils, picking related works, or scoping a sweep.
</p>

<details class="legend">
  <summary>How to read this</summary>
  <p>
    <b>Cohesion</b> is the mean cosine similarity of a group's members to their cluster
    centroid — how tight the group is (0–1; higher = more homogeneous). Members are ordered
    by centrality (most representative first); the label is the two most common domains.
    Groups come from spherical k-means (<code>k=8</code>, <code>seed=42</code>) over the
    blurb embeddings, so they're deterministic.
  </p>
</details>

<div class="groups">
  {#each data.groups as g}
    <section id={g.label}>
      <header>
        <h2>{g.label}</h2>
        <span class="cohesion" title="mean cosine similarity to the cluster centroid">
          cohesion {g.cohesion.toFixed(2)}
        </span>
        <span class="count">{g.members.length}</span>
      </header>
      <div class="members">
        {#each g.members as m}
          <a class="member" href="/project/{m.name}">
            <span class="mname">{m.name}</span>
            <span class="tag accent">{m.stack}</span>
          </a>
        {/each}
      </div>
    </section>
  {/each}
</div>

<style>
  h1 {
    margin: 0 0 0.3rem;
  }
  .lede {
    color: var(--muted);
    margin: 0 0 0.6rem;
  }
  .legend {
    margin: 0 0 1.5rem;
    font-size: 0.85rem;
    color: var(--muted);
  }
  .legend summary {
    cursor: pointer;
    color: var(--accent);
  }
  .legend p {
    margin: 0.5rem 0 0;
    line-height: 1.45;
  }
  .groups {
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
  }
  section {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 1rem 1.2rem;
  }
  header {
    display: flex;
    align-items: baseline;
    gap: 0.7rem;
    padding: 0;
    border: none;
  }
  h2 {
    margin: 0;
    font-size: 1.1rem;
  }
  .cohesion {
    color: var(--muted);
    font-size: 0.8rem;
  }
  .count {
    margin-left: auto;
    color: var(--muted);
    font-size: 0.8rem;
  }
  .members {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
    margin-top: 0.9rem;
  }
  .member {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    background: var(--panel-2);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 0.4rem 0.6rem;
    color: var(--text);
  }
  .member:hover {
    border-color: var(--accent-dim);
    text-decoration: none;
  }
  .mname {
    font-weight: 500;
  }
</style>

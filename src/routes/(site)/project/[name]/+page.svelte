<script lang="ts">
  import Diagram from '$lib/components/Diagram.svelte';
  import LocalQa from '$lib/components/LocalQa.svelte';
  import RelatedList from '$lib/components/RelatedList.svelte';
  import SocialHead from '$lib/components/SocialHead.svelte';
  import StatusBadge from '$lib/components/StatusBadge.svelte';
  import { page } from '$app/stores';

  let { data } = $props();
  const p = $derived(data.project);

  let copied = $state(false);
  async function share() {
    try {
      await navigator.clipboard.writeText($page.url.href);
      copied = true;
      setTimeout(() => (copied = false), 1800);
    } catch {
      copied = false;
    }
  }

  // (axis label, value) pairs for the filter-layer attributes, skipping undefined.
  const attrs = $derived(
    [
      ['language', p.language],
      ['type', p.type],
      ['runtime', p.runtime],
      ['scope', p.scope],
      ['ml-bound', p.ml_bound === undefined ? undefined : String(p.ml_bound)],
      ['AT Protocol', p.at_protocol === undefined ? undefined : String(p.at_protocol)],
      ['visibility', p.visibility]
    ].filter(([, v]) => v !== undefined) as [string, string][]
  );
</script>

<svelte:head><title>atlas — {p.name}</title></svelte:head>
{#if p.visibility === 'public'}
  <SocialHead
    title={`${p.name} — ${p.stack}`}
    description={p.blurb}
    image={`/project/${p.name}/og.png`}
    type="article"
  />
{/if}

<a class="back" href="/">← all projects</a>

<div class="detail">
  <section class="main">
    <header>
      <h1>{p.name}</h1>
      <span class="tag status status-{p.status}">{p.status}</span>
      <span class="tag accent">{p.stack}</span>
      <span class="tag">{p.kind}</span>
    </header>

    <StatusBadge name={p.name} />

    {#if data.playtest}
      <section class="playtest" aria-label="Private playtest">
        <strong>Private playtest · {data.playtest.platform}</strong>
        {#if !data.playtest.url}
          <p>Awaiting Cloudflare deployment. No playable build is hosted here yet.</p>
        {/if}
        <div class="chips">
          {#if data.playtest.url}
            <a class="btn" href={data.playtest.url} target="_blank" rel="noreferrer">Play {p.name} ↗</a>
          {:else}
            <button type="button" class="btn" disabled>Play unavailable</button>
          {/if}
          <a class="btn" href={p.repo.forgejo} target="_blank" rel="noreferrer">Forgejo repo ↗</a>
        </div>
      </section>
    {/if}

    <p class="blurb">{p.blurb}</p>
    {#if p.notes}<p class="notes">{p.notes}</p>{/if}

    <h3>Attributes</h3>
    <dl class="attrs">
      {#each attrs as [k, v]}
        <div><dt>{k}</dt><dd>{v}</dd></div>
      {/each}
    </dl>

    {#if p.domains.length}
      <h3>Domains</h3>
      <div class="chips">{#each p.domains as d}<span class="tag">{d}</span>{/each}</div>
    {/if}

    {#if p.substrates.length}
      <h3>Substrates</h3>
      <div class="chips">{#each p.substrates as s}<span class="tag">{s}</span>{/each}</div>
    {/if}

    {#if data.diagrams.length || data.diagramsEditable}
      <h3>Diagrams</h3>
      <div class="diagrams">
        {#each data.diagrams as d (d.name)}
          <Diagram {...d} editable={data.diagramsEditable} />
        {/each}
      </div>
      {#if data.diagramsEditable}
        <a class="newdiagram" href="/diagrams?new={p.name}">+ new diagram</a>
      {/if}
    {/if}

    {#if data.appearsIn.length}
      <h3>Appears in</h3>
      <div class="chips">
        {#each data.appearsIn as d (`${d.project}/${d.name}`)}
          <a class="tag" href="/diagrams/{d.project}/{d.name}">{d.title} <span class="muted">· {d.project}</span></a>
        {/each}
      </div>
    {/if}

    {#if data.deploymentBoard}
      <a class="btn" href="/workspace/deployments/{data.project.name}">Private deployment checklist →</a>
    {/if}
    {#if data.localQaPath}
      {#key data.localQaPath}
        <LocalQa checkoutPath={data.localQaPath} />
      {/key}
    {/if}

    {#if !data.playtest}
      <h3>Links</h3>
      <div class="chips">
        <a class="btn" href={p.repo.forgejo} target="_blank" rel="noreferrer">Forgejo repo ↗</a>
        {#if p.repo.github}
          <a class="btn" href={p.repo.github} target="_blank" rel="noreferrer">GitHub ↗</a>
        {/if}
        {#if p.visibility === 'public'}
          <button class="btn" type="button" onclick={share}>{copied ? 'Link copied ✓' : 'Share ↗'}</button>
        {/if}
      </div>
    {/if}
  </section>

  <aside class="side">
    {#if p.group}
      <section>
        <h3>Group</h3>
        <a class="grouplink" href="/groups#{encodeURIComponent(p.group.label)}">▣ {p.group.label}</a>
        <span class="cohesion">cohesion {p.group.cohesion.toFixed(2)}</span>
      </section>
    {/if}

    {#if data.related.length}
      <section>
        <h3>Hand-picked related</h3>
        <div class="chips">
          {#each data.related as r}<a class="tag" href="/project/{r.name}">{r.name}</a>{/each}
        </div>
      </section>
    {/if}

    <section>
      <h3>
        Related works
        <span
          class="hint"
          title="Score = cosine similarity of blurb embeddings (0–1, higher = closer). ★ = hand-picked sibling. Chips = shared tags. Top 8."
          >(embedding neighbours)</span
        >
      </h3>
      <RelatedList neighbors={data.neighbors} />
    </section>
  </aside>
</div>

<style>
  .playtest {
    margin: 1rem 0;
    padding: 1rem;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--panel);
  }
  .playtest button:disabled {
    opacity: 0.65;
    cursor: not-allowed;
  }
  .back {
    color: var(--muted);
    font-size: 0.85rem;
  }
  .detail {
    display: grid;
    grid-template-columns: 1fr 300px;
    gap: 2.5rem;
    margin-top: 1rem;
    align-items: start;
  }
  header {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.6rem;
    padding: 0;
    border: none;
  }
  h1 {
    margin: 0;
    font-size: 1.8rem;
  }
  h3 {
    margin: 1.6rem 0 0.5rem;
    font-size: 0.72rem;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--muted);
  }
  .hint {
    text-transform: none;
    letter-spacing: 0;
  }
  /* the hint carries the "how to read these" legend as a hover tooltip */
  .hint[title] {
    cursor: help;
    border-bottom: 1px dotted var(--muted);
  }
  .blurb {
    font-size: 1.05rem;
    color: var(--text);
  }
  .notes {
    color: var(--muted);
    font-size: 0.9rem;
  }
  .attrs {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
    gap: 0.6rem;
    margin: 0;
  }
  .attrs dt {
    font-size: 0.7rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--muted);
  }
  .attrs dd {
    margin: 0.1rem 0 0;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .diagrams {
    display: grid;
    gap: 1.2rem;
  }
  .newdiagram {
    display: inline-block;
    margin-top: 0.5rem;
    font-size: 0.85rem;
  }
  .grouplink {
    display: block;
    margin-bottom: 0.25rem;
  }
  .cohesion {
    color: var(--muted);
    font-size: 0.8rem;
  }
  @media (max-width: 820px) {
    .detail {
      grid-template-columns: 1fr;
    }
  }
</style>

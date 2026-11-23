<script lang="ts">
  import { diagramSrc, onDiagramUpdate } from '$lib/diagramHmr';
  import Caption from '$lib/components/Caption.svelte';

  let { data } = $props();
  const m = $derived(data.meta);

  // svelte-ignore state_referenced_locally — replaced in place by the dev hot reload
  let svg = $state(data.svg);
  let err = $state<string | null>(null);
  let scale = $state(1);
  let natural = { w: 0, h: 0 };
  let host: HTMLDivElement | undefined = $state();
  let stage: HTMLDivElement | undefined = $state();

  $effect(() => {
    svg = data.svg; // navigating between diagrams
  });

  /** Size the inlined SVG from its viewBox × scale; make external links open in a new tab. */
  function apply() {
    const root = host?.querySelector('svg');
    if (!root) return;
    const vb = root.getAttribute('viewBox')?.split(/\s+/).map(Number);
    if (vb && vb.length === 4) natural = { w: vb[2], h: vb[3] };
    root.style.width = `${natural.w * scale}px`;
    root.style.height = `${natural.h * scale}px`;
    root.style.maxWidth = 'none';
    for (const a of host?.querySelectorAll('a') ?? []) {
      const href = a.getAttribute('href') ?? a.getAttribute('xlink:href') ?? '';
      if (/^https?:\/\//.test(href)) {
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
      }
    }
  }

  /** Whole diagram in view (width AND height of the stage). */
  function fit() {
    if (!stage || !natural.w) return;
    const maxH = window.innerHeight * 0.78;
    scale = Math.min(1.5, (stage.clientWidth - 32) / natural.w, (maxH - 32) / natural.h);
  }

  /** First paint: fit the width, but never upscale past 100% (tall maps stay readable). */
  function initialScale() {
    if (!stage || !natural.w) return;
    scale = Math.min(1, (stage.clientWidth - 32) / natural.w);
  }

  $effect(() => {
    void svg;
    void scale;
    queueMicrotask(apply);
  });

  let fitted = false;
  $effect(() => {
    void svg;
    if (!fitted && host) {
      queueMicrotask(() => {
        apply();
        initialScale();
        fitted = true;
      });
    }
  });

  const zoom = (f: number) => (scale = Math.max(0.2, Math.min(4, scale * f)));

  // Dev hot reload: refetch the SVG text when this diagram re-renders.
  $effect(() =>
    onDiagramUpdate(m.project, m.name, async (u) => {
      if (!u.ok) {
        err = u.error ?? 'render failed';
        return;
      }
      err = null;
      const res = await fetch(diagramSrc(m.project, m.name, u.v ?? String(Date.now())));
      if (res.ok) svg = await res.text();
    })
  );
</script>

<svelte:head><title>atlas — {m.title}</title></svelte:head>

<a class="back" href="/diagrams">← diagrams</a>

<header>
  <div>
    <h1>{m.title}</h1>
    <p class="owner">
      {#if data.ownerRepo}
        <a href="/project/{m.project}">{m.project}</a>
        {#if data.ownerRepo.forgejo}
          · <a href={data.ownerRepo.forgejo} target="_blank" rel="noreferrer">Forgejo ↗</a>
        {/if}
        {#if data.ownerRepo.github}
          · <a href={data.ownerRepo.github} target="_blank" rel="noreferrer">GitHub ↗</a>
        {/if}
      {:else}
        {data.ownerLabel}
      {/if}
    </p>
  </div>
  <div class="tools">
    <button class="btn" type="button" onclick={() => zoom(1 / 1.25)} aria-label="zoom out">−</button>
    <span class="pct">{Math.round(scale * 100)}%</span>
    <button class="btn" type="button" onclick={() => zoom(1.25)} aria-label="zoom in">+</button>
    <button class="btn" type="button" onclick={fit}>Fit</button>
    <button class="btn" type="button" onclick={() => (scale = 1)}>1:1</button>
    {#if data.editable}<a class="btn" href="/diagrams/{m.project}/{m.name}/edit">Edit ✎</a>{/if}
  </div>
</header>

{#if m.caption}<p class="caption"><Caption text={m.caption} /></p>{/if}

<div class="stage" bind:this={stage}>
  <!-- Our own d2 render: link targets are allow-listed at render time (http(s) / path / #)
       and a test asserts no script or on*= handlers in any committed SVG. -->
  <div class="svg" bind:this={host}>{@html svg}</div>
  {#if err}<pre class="err" role="alert">{err}</pre>{/if}
</div>

<footer class="meta">
  {#if m.links?.length}
    <div>
      <h3>Links to</h3>
      <div class="chips">
        {#each m.links as l}<a class="tag" href="/project/{l}">{l}</a>{/each}
      </div>
    </div>
  {/if}
  {#if data.siblings.length}
    <div>
      <h3>More from {data.ownerLabel}</h3>
      <div class="chips">
        {#each data.siblings as s}<a class="tag" href="/diagrams/{s.project}/{s.name}">{s.title}</a>{/each}
      </div>
    </div>
  {/if}
  <p class="hint">Click a node with a ↗ link icon to open its Forgejo / GitHub repo.</p>
</footer>

<style>
  .back {
    color: var(--muted);
    font-size: 0.85rem;
  }
  header {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 0.8rem;
    margin: 0.6rem 0 0.4rem;
  }
  h1 {
    margin: 0;
    font-size: 1.5rem;
  }
  .owner {
    margin: 0.15rem 0 0;
    color: var(--muted);
    font-size: 0.9rem;
  }
  .tools {
    display: flex;
    align-items: center;
    gap: 0.35rem;
  }
  .pct {
    min-width: 3.2rem;
    text-align: center;
    color: var(--muted);
    font-size: 0.85rem;
  }
  .caption {
    color: var(--muted);
    margin: 0.2rem 0 0.8rem;
  }
  .stage {
    position: relative;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 1rem;
    overflow: auto;
    max-height: 78vh;
  }
  .svg :global(svg) {
    display: block;
    margin: 0 auto;
  }
  .svg :global(a) {
    cursor: pointer;
  }
  .err {
    position: sticky;
    bottom: 0;
    margin: 0.6rem 0 0;
    padding: 0.6rem 0.75rem;
    background: color-mix(in srgb, var(--bad) 14%, var(--panel));
    border: 1px solid var(--bad);
    border-radius: 6px;
    font-size: 0.8rem;
    white-space: pre-wrap;
  }
  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 1.5rem;
    margin-top: 1rem;
  }
  h3 {
    margin: 0 0 0.4rem;
    font-size: 0.72rem;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--muted);
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .hint {
    width: 100%;
    margin: 0;
    color: var(--muted);
    font-size: 0.8rem;
  }
</style>

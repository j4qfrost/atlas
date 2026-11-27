<script lang="ts">
  import { diagramSrc, onDiagramUpdate } from '$lib/diagramHmr';
  import Caption from '$lib/components/Caption.svelte';
  import { decodeId, parseEdgeId } from '$lib/studio/srcmap';
  import ExplainPanel from '$lib/components/ExplainPanel.svelte';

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
    focus = null;
    source = null;
    showSource = false;
  });

  // ── source panel: the shareable .d2 (author comments stripped server-side) ────────────────
  let showSource = $state(false);
  let source = $state<string | null>(null);
  let sourceErr = $state<string | null>(null);
  let copied = $state<string | null>(null);
  const base = $derived(`/diagrams/${m.project}/${m.name}`);

  async function toggleSource() {
    showSource = !showSource;
    if (!showSource || source !== null) return;
    sourceErr = null;
    try {
      const r = await fetch(`${base}.d2`);
      if (!r.ok) throw new Error(r.status === 429 ? 'slow down' : `source unavailable (${r.status})`);
      source = await r.text();
    } catch (e) {
      sourceErr = e instanceof Error ? e.message : 'source unavailable';
    }
  }

  async function copy(what: 'source' | 'embed') {
    const text =
      what === 'source'
        ? (source ?? '')
        : `[![${m.title}](${location.origin}${base}.svg)](${location.origin}${base})`;
    try {
      await navigator.clipboard.writeText(text);
      copied = what;
      setTimeout(() => (copied = null), 1500);
    } catch {}
  }

  // ── click-to-focus: an unlinked node (or edge) lights up with its connections ─────────────
  let focus = $state<string | null>(null);
  /** id → group, for every d2 shape/edge group in the inlined SVG (re-tagged on each render). */
  let groups = new Map<string, Element>();

  function tag() {
    groups = new Map();
    for (const g of host?.querySelectorAll('svg g[class]') ?? []) {
      const id = decodeId(g.getAttribute('class') ?? '');
      if (!id) continue;
      g.setAttribute('data-el', id);
      groups.set(id, g);
    }
  }

  const within = (id: string, node: string) => id === node || id.startsWith(`${node}.`);
  /** `a.b.c` → [a, a.b] — containers stay half-lit around a lit child, for context. */
  const ancestors = (id: string) =>
    id.split('.').slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join('.'));

  function applyFocus() {
    const root = host?.querySelector('svg');
    if (!root) return;
    for (const g of groups.values()) g.classList.remove('lit', 'ctx', 'focus');
    root.classList.toggle('focusing', !!focus);
    if (!focus) return;
    const lit = new Set<string>();
    const edge = parseEdgeId(focus);
    const nodes = edge ? [edge.src, edge.dst] : [focus];
    if (edge) lit.add(focus);
    for (const [id] of groups) {
      if (nodes.some((n) => within(id, n))) lit.add(id); // the node and anything inside it
      const e = parseEdgeId(id);
      if (!edge && e && (within(e.src, focus) || within(e.dst, focus))) {
        lit.add(id);
        lit.add(e.src);
        lit.add(e.dst);
      }
    }
    for (const id of lit) groups.get(id)?.classList.add('lit');
    for (const id of lit)
      for (const a of ancestors(id)) if (!lit.has(a)) groups.get(a)?.classList.add('ctx');
    groups.get(focus)?.classList.add('focus');
  }

  function onStageClick(e: MouseEvent) {
    const t = e.target as Element;
    if (t.closest('a')) return; // linked node: let it navigate
    const id = t.closest('[data-el]')?.getAttribute('data-el') ?? null;
    focus = id && id !== focus ? id : null; // click again / on the background clears
    applyFocus();
  }

  // ── right-click menu: Explain / highlight / open link / copy id ──────────────────────────
  let menu = $state<{ x: number; y: number; id: string; label: string; href: string | null } | null>(null);
  let explaining = $state<{ id: string; label: string } | null>(null);

  /** A shape's name: the first line of its own label (d2 renders lines as <tspan>s). */
  function labelOf(id: string): string {
    const own = groups.get(id)?.querySelector(':scope > text');
    const first = own?.querySelector('tspan') ?? own;
    return (first?.textContent?.trim() || id.split('.').at(-1)) ?? id;
  }

  function onContextMenu(e: MouseEvent) {
    const t = e.target as Element;
    // innermost SHAPE under the cursor (edges have no explanation of their own)
    let el: Element | null = t.closest('[data-el]');
    while (el && parseEdgeId(el.getAttribute('data-el') ?? '')) el = el.parentElement?.closest('[data-el]') ?? null;
    const id = el?.getAttribute('data-el');
    if (!id) return; // background: keep the browser menu
    e.preventDefault();
    const a = t.closest('a');
    menu = {
      x: Math.min(e.clientX, window.innerWidth - 220),
      y: Math.min(e.clientY, window.innerHeight - 170),
      id,
      label: labelOf(id),
      href: a?.getAttribute('href') ?? a?.getAttribute('xlink:href') ?? null
    };
  }

  function menuExplain() {
    if (menu) explaining = { id: menu.id, label: menu.label };
    menu = null;
  }
  function menuFocus() {
    if (menu) {
      focus = menu.id;
      applyFocus();
    }
    menu = null;
  }
  function menuCopy() {
    if (menu) void navigator.clipboard?.writeText(menu.id);
    menu = null;
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape' && menu) {
      menu = null;
      return;
    }
    if (e.key === 'Escape' && focus) {
      focus = null;
      applyFocus();
    }
  }

  /** Size the inlined SVG from its viewBox × scale; make external links open in a new tab. */
  function apply() {
    const root = host?.querySelector('svg');
    if (!root) return;
    const vb = root.getAttribute('viewBox')?.split(/\s+/).map(Number);
    if (vb && vb.length === 4) natural = { w: vb[2], h: vb[3] };
    root.style.width = `${natural.w * scale}px`;
    root.style.height = `${natural.h * scale}px`;
    root.style.maxWidth = 'none';
    tag();
    applyFocus();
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

<svelte:window onkeydown={onKey} />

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
    <button class="btn" type="button" aria-expanded={showSource} onclick={toggleSource}>Source</button>
    <a class="btn" href="{base}.svg" download="{m.project}-{m.name}.svg">SVG ↓</a>
    {#if data.embeddable}
      <button class="btn" type="button" onclick={() => copy('embed')} title="Markdown image link for a README or blog post">
        {copied === 'embed' ? 'Copied' : 'Embed'}
      </button>
    {/if}
    {#if data.editable}<a class="btn" href="/studio?d={m.project}/{m.name}">Edit ✎</a>{/if}
  </div>
</header>

{#if m.caption}<p class="caption"><Caption text={m.caption} /></p>{/if}

<div class="stage" bind:this={stage}>
  <!-- Our own d2 render: link targets are allow-listed at render time (http(s) / path / #)
       and a test asserts no script or on*= handlers in any committed SVG. -->
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions — mouse
       focus aid only; Escape clears it, and links inside stay keyboard-reachable -->
  <div class="svg" bind:this={host} onclick={onStageClick} oncontextmenu={onContextMenu}>{@html svg}</div>
  {#if err}<pre class="err" role="alert">{err}</pre>{/if}
</div>

{#if showSource}
  <section class="source" aria-label="D2 source">
    <div class="source-bar">
      <span>{m.name}.d2 · <a href="https://d2lang.com" target="_blank" rel="noreferrer">D2</a> source</span>
      <span>
        {#if source}<button class="btn" type="button" onclick={() => copy('source')}>{copied === 'source' ? 'Copied' : 'Copy'}</button>{/if}
        <a class="btn" href="{base}.d2?download">Download .d2</a>
      </span>
    </div>
    {#if sourceErr}
      <p class="err" role="alert">{sourceErr}</p>
    {:else if source === null}
      <p class="hint">Loading…</p>
    {:else}
      <pre><code>{source}</code></pre>
    {/if}
  </section>
{/if}

{#if menu}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="scrim" onclick={() => (menu = null)} oncontextmenu={(e) => { e.preventDefault(); menu = null; }}></div>
  <div class="ctx" role="menu" style="left:{menu.x}px; top:{menu.y}px">
    <p class="ctx-title">{menu.label}</p>
    <!-- svelte-ignore a11y_autofocus -->
    <button role="menuitem" type="button" autofocus onclick={menuExplain}>Explain this node</button>
    <button role="menuitem" type="button" onclick={menuFocus}>Highlight connections</button>
    {#if menu.href}
      <a role="menuitem" href={menu.href} target={/^https?:/.test(menu.href) ? '_blank' : undefined} rel="noopener noreferrer" onclick={() => (menu = null)}>Open link ↗</a>
    {/if}
    <button role="menuitem" type="button" onclick={menuCopy}>Copy node id</button>
  </div>
{/if}

{#if explaining}
  <ExplainPanel project={m.project} name={m.name} node={explaining.id} label={explaining.label} onclose={() => (explaining = null)} />
{/if}

<footer class="meta">
  {#if data.links.length}
    <div>
      <h3>Links to</h3>
      <div class="chips">
        {#each data.links as l}<a class="tag" href="/project/{l}">{l}</a>{/each}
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
  <p class="hint">
    Linked nodes open their repo or project page; click any other node to highlight its
    connections (Esc or click again to clear). Right-click a node to have it explained from the
    project's source comments and docs.
  </p>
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
  .source {
    margin-top: 0.8rem;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }
  .source-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
    padding: 0.45rem 0.7rem;
    border-bottom: 1px solid var(--border);
    color: var(--muted);
    font-size: 0.85rem;
  }
  .source-bar span:last-child {
    display: flex;
    gap: 0.35rem;
  }
  .source pre {
    margin: 0;
    padding: 0.8rem 1rem;
    max-height: 60vh;
    overflow: auto;
    font-size: 0.8rem;
    line-height: 1.45;
  }
  .source .err,
  .source .hint {
    padding: 0.6rem 0.8rem;
    margin: 0;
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
  .svg :global(a),
  .svg :global([data-el]) {
    cursor: pointer;
  }
  .svg :global([data-el]:hover > .shape),
  .svg :global([data-el]:hover > path.connection) {
    filter: brightness(1.25);
  }
  .svg :global(svg.focusing [data-el]) {
    transition: opacity 0.15s;
  }
  .svg :global(svg.focusing [data-el]:not(.lit, .ctx)) {
    opacity: 0.12;
  }
  .svg :global(svg.focusing [data-el].ctx) {
    opacity: 0.45;
  }
  .svg :global([data-el].focus > .shape),
  .svg :global([data-el].focus > path.connection) {
    filter: drop-shadow(0 0 6px var(--accent, #cba6f7));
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
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 49;
  }
  .ctx {
    position: fixed;
    z-index: 50;
    min-width: 13rem;
    display: flex;
    flex-direction: column;
    padding: 0.3rem;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 8px;
    box-shadow: 0 10px 30px rgb(0 0 0 / 0.45);
  }
  .ctx-title {
    margin: 0.2rem 0.6rem 0.3rem;
    font-size: 0.72rem;
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 16rem;
  }
  .ctx button,
  .ctx a {
    text-align: left;
    background: none;
    border: 0;
    border-radius: 5px;
    padding: 0.4rem 0.6rem;
    color: var(--text);
    font: inherit;
    font-size: 0.88rem;
    cursor: pointer;
  }
  .ctx button:hover,
  .ctx a:hover,
  .ctx button:focus-visible {
    background: color-mix(in srgb, var(--border) 45%, transparent);
    outline: none;
  }
  .hint {
    width: 100%;
    margin: 0;
    color: var(--muted);
    font-size: 0.8rem;
  }
</style>

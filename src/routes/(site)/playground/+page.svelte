<script lang="ts">
  import { onMount } from 'svelte';
  import CodeEditor from '$lib/studio/CodeEditor.svelte';
  import { parseDiagnostics } from '$lib/studio/diagnostics';
  import type { Diagnostic } from '$lib/studio/types';
  import { MAX_SOURCE, decodeShare, encodeShare } from '$lib/playgroundShare';

  let { data } = $props();

  const KEY = 'playground';
  const DRAFT = 'atlas.playground.draft';
  const STARTER = `# Edit me: this renders in your browser, not on the server.
direction: right

you: You {shape: person}
editor: D2 source
frame: "D2 (wasm)\\nsandboxed frame" {
  style.stroke-dash: 3
}
svg: SVG {shape: page}

you -> editor: type
editor -> frame: postMessage
frame -> svg: render
`;

  const THEMES = [
    { id: 0, label: 'Neutral' },
    { id: 1, label: 'Neutral grey' },
    { id: 3, label: 'Flagship' },
    { id: 4, label: 'Cool classics' },
    { id: 100, label: 'Vanilla nitro' },
    { id: 200, label: 'Dark mauve' },
    { id: 300, label: 'Terminal' }
  ];

  let editor: ReturnType<typeof CodeEditor> | undefined = $state();
  let frame: HTMLIFrameElement | undefined = $state();
  let source = $state(STARTER);
  let layout = $state<'elk' | 'dagre' | 'tala'>('elk');
  let themeID = $state(0);
  let sketch = $state(false);
  let fit = $state(true);
  let status = $state<'loading' | 'ready' | 'rendering' | 'fatal'>('loading');
  let engine = $state<string | null>(null);
  let ms = $state<number | null>(null);
  let errors = $state<Diagnostic[]>([]);
  let note = $state<string | null>(null);
  let pick = $state('');

  let seq = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pendingExport: ((svg: string) => void) | null = null;

  const send = (m: Record<string, unknown>) => frame?.contentWindow?.postMessage(m, '*');

  function render() {
    if (status === 'loading' || status === 'fatal') return;
    status = 'rendering';
    send({ type: 'render', id: ++seq, source, options: { layout, themeID, sketch } });
  }
  function schedule(delay = 350) {
    clearTimeout(timer);
    timer = setTimeout(render, delay);
  }

  function flash(msg: string) {
    note = msg;
    setTimeout(() => (note = null), 2200);
  }

  // Everything from the frame is untrusted (it runs whatever D2 a share link carries): accept only
  // messages from our own iframe, and treat their contents as plain data.
  function onMessage(e: MessageEvent) {
    if (!frame || e.source !== frame.contentWindow) return;
    const m = e.data as Record<string, unknown>;
    if (!m || typeof m.type !== 'string') return;
    if (m.type === 'ready') {
      engine = typeof m.version === 'string' ? m.version : null;
      status = 'ready';
      send({ type: 'fit', fit });
      render();
    } else if (m.type === 'fatal') {
      status = 'fatal';
      errors = [{ line: 0, col: 0, message: String(m.error ?? 'renderer failed to start') }];
    } else if (m.type === 'rendered' && m.id === seq) {
      status = 'ready';
      ms = typeof m.ms === 'number' ? m.ms : null;
      errors = [];
      editor?.setDiagnostics([]);
    } else if (m.type === 'error' && m.id === seq) {
      status = 'ready';
      const text = String(m.error ?? '').replace(/(^|\n)index:/g, '$1-:');
      errors = parseDiagnostics(text);
      editor?.setDiagnostics(errors.filter((d) => d.line > 0));
    } else if (m.type === 'svg' && pendingExport) {
      pendingExport(typeof m.svg === 'string' ? m.svg : '');
      pendingExport = null;
    }
  }

  function setSource(doc: string, reset = true) {
    source = doc.slice(0, MAX_SOURCE);
    if (reset) editor?.reset(KEY, source);
    schedule(0);
  }

  async function openDiagram(id: string) {
    if (!id) return;
    const r = await fetch(`/diagrams/${id}.d2`);
    pick = '';
    if (!r.ok) return flash(`couldn't load ${id} (${r.status})`);
    setSource(await r.text());
    history.replaceState(null, '', location.pathname);
  }

  async function share() {
    const hash = `d2=${await encodeShare(source)}`;
    history.replaceState(null, '', `#${hash}`);
    try {
      await navigator.clipboard.writeText(location.href);
      flash('link copied: the diagram lives in the link, nothing is stored');
    } catch {
      flash('link is in the address bar');
    }
  }

  function download() {
    pendingExport = (svg) => {
      if (!svg) return flash('nothing rendered yet');
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'diagram.svg';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    send({ type: 'export' });
  }

  onMount(() => {
    addEventListener('message', onMessage);
    (async () => {
      const shared = await decodeShare(location.hash);
      const draft = shared ?? localStorage.getItem(DRAFT);
      source = (draft ?? STARTER).slice(0, MAX_SOURCE);
      editor?.open(KEY, source);
      if (shared) flash('opened a shared diagram');
      schedule(0);
    })();
    return () => removeEventListener('message', onMessage);
  });

  $effect(() => {
    // re-render on option changes
    void layout;
    void themeID;
    void sketch;
    schedule(0);
  });
  $effect(() => send({ type: 'fit', fit }));
</script>

<svelte:head><title>atlas — D2 playground</title></svelte:head>

<header class="head">
  <div>
    <h1>D2 playground</h1>
    <p class="lede">
      Write <a href="https://d2lang.com" target="_blank" rel="noreferrer">D2</a> and see it render
      live. It runs entirely in your browser (the pinned D2 {data.version ?? ''} wasm, in a sandboxed
      frame); nothing you type is sent anywhere, and share links carry the diagram in the URL.
    </p>
  </div>
</header>

{#if !data.version}
  <p class="lede">The renderer isn't published on this instance yet.</p>
{:else}
  <div class="bar">
    <select bind:value={pick} onchange={() => openDiagram(pick)} aria-label="start from a diagram">
      <option value="">Start from a diagram…</option>
      {#each data.diagrams as d}<option value={d.id}>{d.id} — {d.title}</option>{/each}
    </select>
    <button class="btn" type="button" onclick={() => setSource(STARTER)}>New</button>
    <span class="sep"></span>
    <label>layout
      <select bind:value={layout}>
        <option value="elk">elk</option>
        <option value="dagre">dagre</option>
        <option value="tala">tala</option>
      </select>
    </label>
    <label>theme
      <select bind:value={themeID}>
        {#each THEMES as t}<option value={t.id}>{t.label}</option>{/each}
      </select>
    </label>
    <label><input type="checkbox" bind:checked={sketch} /> sketch</label>
    <label><input type="checkbox" bind:checked={fit} /> fit</label>
    <span class="sep"></span>
    <button class="btn" type="button" onclick={share}>Share link</button>
    <button class="btn" type="button" onclick={download}>SVG ↓</button>
  </div>

  <div class="split">
    <div class="pane code">
      <CodeEditor
        bind:this={editor}
        projects={data.projects}
        onchange={(_k, doc) => {
          source = doc;
          try {
            localStorage.setItem(DRAFT, doc);
          } catch {}
          schedule();
        }}
        oncursor={() => {}}
        onsave={render}
      />
    </div>
    <div class="pane out">
      <iframe
        bind:this={frame}
        src="/playground/frame"
        sandbox="allow-scripts"
        title="D2 render output"
        referrerpolicy="no-referrer"
      ></iframe>
      {#if status === 'loading'}
        <div class="overlay">Loading the D2 renderer (about 8 MB, cached after the first visit)…</div>
      {/if}
    </div>
  </div>

  <footer class="status" aria-live="polite">
    {#if note}<span class="note">{note}</span>{/if}
    {#if errors.length}
      {#each errors as e}
        <button class="err" type="button" onclick={() => e.line && editor?.gotoLine(e.line)}>
          {e.line ? `line ${e.line}: ` : ''}{e.message}
        </button>
      {/each}
    {:else if status === 'rendering'}
      <span>rendering…</span>
    {:else if status === 'ready' && ms !== null}
      <span>rendered in {ms} ms · {layout}{engine ? ` · d2 ${engine}` : ''}</span>
    {/if}
  </footer>
{/if}

<style>
  .head h1 {
    margin: 0 0 0.3rem;
  }
  .lede {
    color: var(--muted);
    margin: 0 0 0.8rem;
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 0.6rem;
    font-size: 0.85rem;
    color: var(--muted);
  }
  .bar select {
    background: var(--panel);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 0.25rem 0.4rem;
    font: inherit;
  }
  .bar label {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
  }
  .sep {
    flex: 0 0 1px;
    align-self: stretch;
    background: var(--border);
    margin: 0 0.2rem;
  }
  .split {
    display: grid;
    grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
    gap: 0.6rem;
    height: 70vh;
    min-height: 420px;
  }
  @media (max-width: 860px) {
    .split {
      grid-template-columns: 1fr;
      grid-template-rows: 45vh 55vh;
      height: auto;
    }
  }
  .pane {
    position: relative;
    min-height: 0;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    overflow: hidden;
    background: var(--panel);
  }
  iframe {
    display: block;
    width: 100%;
    height: 100%;
    border: 0;
    background: #fff;
  }
  .overlay {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    padding: 1rem;
    text-align: center;
    color: var(--muted);
    background: var(--panel);
    font-size: 0.9rem;
  }
  .status {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem 0.8rem;
    min-height: 1.6rem;
    margin-top: 0.5rem;
    color: var(--muted);
    font-size: 0.82rem;
  }
  .note {
    color: var(--good);
  }
  .err {
    background: color-mix(in srgb, var(--bad) 14%, var(--panel));
    border: 1px solid var(--bad);
    color: var(--text);
    border-radius: 6px;
    padding: 0.1rem 0.5rem;
    font: inherit;
    font-size: 0.8rem;
    cursor: pointer;
    text-align: left;
  }
</style>

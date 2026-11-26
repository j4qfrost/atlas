<script lang="ts">
  import { goto } from '$app/navigation';
  import Diagram from '$lib/components/Diagram.svelte';
  import { onDiagramUpdate } from '$lib/diagramHmr';

  let { data } = $props();

  // svelte-ignore state_referenced_locally — the editor owns the buffer after first load
  let source = $state(data.source);
  // svelte-ignore state_referenced_locally
  let v = $state<string | null>(data.meta?.v ?? null);
  let status = $state<'idle' | 'dirty' | 'saving' | 'rendering' | 'ok' | 'error'>('idle');
  let detail = $state('');
  let savedAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function save() {
    clearTimeout(timer);
    status = 'saving';
    savedAt = performance.now();
    try {
      const res = await fetch(`/diagrams/${data.project}/${data.name}/source`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ source })
      });
      if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
      // Rendered synchronously server-side (works on any editing instance, HMR or not).
      const r = (await res.json()) as
        | { ok: true; v: string; title: string; caption: string }
        | { ok: false; error: string };
      onResult(r.ok ? { ok: true, v: r.v, title: r.title, caption: r.caption } : r);
    } catch (e) {
      status = 'error';
      detail = String(e);
    }
  }

  function onInput() {
    status = 'dirty';
    clearTimeout(timer);
    timer = setTimeout(save, 400);
  }

  function onKeydown(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key === 's') {
      e.preventDefault();
      save();
    } else if (e.key === 'Tab' && !e.shiftKey) {
      // indent instead of leaving the editor
      e.preventDefault();
      const ta = e.currentTarget as HTMLTextAreaElement;
      const { selectionStart: s, selectionEnd: end } = ta;
      source = `${source.slice(0, s)}  ${source.slice(end)}`;
      queueMicrotask(() => ta.setSelectionRange(s + 2, s + 2));
      onInput();
    }
  }

  let preview: ReturnType<typeof Diagram> | undefined = $state();

  function onResult(
    u: { ok: true; v?: string; title?: string; caption?: string } | { ok: false; error?: string }
  ) {
    if (u.ok) {
      v = u.v ?? v;
      status = 'ok';
      detail = `rendered in ${Math.round(performance.now() - savedAt)}ms`;
      if (u.v) preview?.update({ v: u.v, title: u.title, caption: u.caption });
    } else {
      status = 'error';
      detail = u.error ?? 'render failed';
    }
  }

  // Other tabs / your own $EDITOR saving the file (dev only).
  $effect(() =>
    onDiagramUpdate(data.project, data.name, (u) => {
      if (u.removed) return;
      onResult(u.ok ? { ok: true, v: u.v, title: u.title, caption: u.caption } : { ok: false, error: u.error });
    })
  );

  async function remove() {
    if (!confirm(`Delete ${data.project}/${data.name}? This removes the .d2 source and its render.`)) return;
    const res = await fetch(`/diagrams/${data.project}/${data.name}/source`, { method: 'DELETE' });
    if (res.ok) goto(data.namespace ? '/diagrams' : `/project/${data.project}`);
    else {
      status = 'error';
      detail = `delete failed: ${res.status}`;
    }
  }

  const hmr = import.meta.hot !== undefined;
</script>

<svelte:head><title>atlas — edit {data.project}/{data.name}</title></svelte:head>

<a class="back" href={data.namespace ? '/diagrams' : `/project/${data.project}`}>← {data.namespace ? 'diagrams' : data.project}</a>
{#if v}· <a class="back" href="/diagrams/{data.project}/{data.name}">view</a>{/if}

<header>
  <h1>{data.project}/<span>{data.name}</span>.d2</h1>
  <span class="status s-{status}">
    {#if status === 'idle'}{data.isNew ? 'new — not saved yet' : 'saved'}
    {:else if status === 'dirty'}editing…
    {:else if status === 'saving'}saving…
    {:else if status === 'rendering'}rendering…
    {:else if status === 'ok'}✓ {detail}
    {:else}✗ error{/if}
  </span>
  <button class="btn" type="button" onclick={save}>Save ⌘S</button>
  {#if !data.isNew}<button class="btn danger" type="button" onclick={remove}>Delete</button>{/if}
</header>
{#if !hmr}
  <p class="hint">Editing on a running instance — saves render server-side.</p>
{/if}

<div class="split">
  <textarea
    bind:value={source}
    oninput={onInput}
    onkeydown={onKeydown}
    spellcheck="false"
    autocomplete="off"
    aria-label="D2 source"
  ></textarea>
  <div class="preview">
    {#if v}
      <Diagram
        bind:this={preview}
        project={data.project}
        name={data.name}
        title={data.meta?.title ?? data.name}
        {v}
        showMeta={false}
      />
    {:else}
      <div class="empty">Save to render the first preview.</div>
    {/if}
    {#if status === 'error'}<pre class="err">{detail}</pre>{/if}
    <p class="hint">
      Autosaves 400ms after you stop typing → <code>diagrams/{data.project}/{data.name}.d2</code> →
      d2 → swapped in here. Link nodes to repos with <code>link: repo:&lt;project&gt;</code>
      (also <code>forgejo:</code>, <code>github:</code>, <code>project:</code>). Editing the file in your own editor works too. Metadata comes from leading
      <code># title:</code> / <code># caption:</code> comments. Commit
      <code>diagrams/</code> + <code>data/diagrams*</code>.
    </p>
  </div>
</div>

<style>
  .back {
    color: var(--muted);
    font-size: 0.85rem;
  }
  header {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    margin: 0.6rem 0 0.8rem;
    flex-wrap: wrap;
  }
  h1 {
    margin: 0;
    font-size: 1.2rem;
    font-family: ui-monospace, 'SF Mono', Menlo, monospace;
    color: var(--muted);
  }
  h1 span {
    color: var(--text);
  }
  .status {
    font-size: 0.8rem;
    color: var(--muted);
  }
  .s-ok {
    color: var(--good);
  }
  .s-error {
    color: var(--bad);
  }
  .s-dirty,
  .s-saving,
  .s-rendering {
    color: var(--warn);
  }
  header .btn:first-of-type {
    margin-left: auto;
  }
  .danger {
    color: var(--bad);
    border-color: color-mix(in srgb, var(--bad) 45%, var(--border));
  }
  .split {
    display: grid;
    grid-template-columns: minmax(320px, 2fr) 3fr;
    gap: 1rem;
    align-items: start;
  }
  textarea {
    width: 100%;
    min-height: 70vh;
    resize: vertical;
    background: var(--panel);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 0.8rem;
    font-family: ui-monospace, 'SF Mono', Menlo, monospace;
    font-size: 0.85rem;
    line-height: 1.5;
    tab-size: 2;
  }
  textarea:focus {
    outline: 1px solid var(--accent);
  }
  .preview {
    position: sticky;
    top: 1rem;
  }
  .empty {
    display: grid;
    place-items: center;
    min-height: 240px;
    border: 1px dashed var(--border);
    border-radius: var(--radius);
    color: var(--muted);
  }
  .err {
    margin: 0.6rem 0 0;
    padding: 0.6rem 0.75rem;
    border: 1px solid var(--bad);
    border-radius: 6px;
    font-size: 0.8rem;
    white-space: pre-wrap;
  }
  .hint,
  .warn {
    color: var(--muted);
    font-size: 0.8rem;
  }
  .warn {
    color: var(--warn);
  }
  @media (max-width: 900px) {
    .split {
      grid-template-columns: 1fr;
    }
    .preview {
      position: static;
    }
  }
</style>

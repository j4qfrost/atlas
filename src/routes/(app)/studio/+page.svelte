<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { replaceState } from '$app/navigation';
  import { page } from '$app/stores';
  import CodeEditor from '$lib/studio/CodeEditor.svelte';
  import Preview from '$lib/studio/Preview.svelte';
  import { findDeclaration, idAtLine } from '$lib/studio/srcmap';
  import type { Diagnostic, GitState, PreviewResult, StudioEntry } from '$lib/studio/types';

  let { data } = $props();

  // ── workspace state ──────────────────────────────────────────────────────────────────────
  // svelte-ignore state_referenced_locally — the studio refreshes these itself after writes
  let entries = $state<StudioEntry[]>(data.entries);
  // svelte-ignore state_referenced_locally
  let git = $state<GitState>(data.git);
  const SEG = /^[a-z0-9][a-z0-9-]{0,79}$/;

  interface Buf {
    key: string;
    owner: string;
    name: string;
    doc: string;
    /** what's on disk (as last loaded/saved) — dirty = doc !== saved */
    saved: string;
    /** sha256 of `saved` on disk; null = file doesn't exist yet */
    baseSha: string | null;
    svg: string | null;
    error: string | null;
    diagnostics: Diagnostic[];
    renderMs: number | null;
    rendering: boolean;
    saving: boolean;
    conflict: boolean;
    line: number;
  }

  let bufs = $state<Buf[]>([]);
  let activeKey = $state<string | null>(null);
  const active = $derived(bufs.find((b) => b.key === activeKey) ?? null);
  const dirtyCount = $derived(bufs.filter((b) => b.doc !== b.saved).length);
  const keyOf = (owner: string, name: string) => `${owner}/${name}`;

  let editor: ReturnType<typeof CodeEditor> | undefined = $state();
  let preview: ReturnType<typeof Preview> | undefined = $state();
  let filterInput: HTMLInputElement | undefined = $state();

  let toast = $state<{ msg: string; kind: 'ok' | 'err' } | null>(null);
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  function notify(msg: string, kind: 'ok' | 'err' = 'ok') {
    toast = { msg, kind };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toast = null), kind === 'err' ? 6000 : 2500);
  }

  // ── prefs (per-viewer conveniences only) ─────────────────────────────────────────────────
  const PREFS = 'atlas.studio.prefs';
  let autosave = $state(false);
  let split = $state(0.45);
  let layout = $state<'split' | 'code' | 'preview'>('split');
  let showSidebar = $state(true);
  onMount(() => {
    try {
      const p = JSON.parse(localStorage.getItem(PREFS) ?? '{}');
      if (typeof p.autosave === 'boolean') autosave = p.autosave;
      if (typeof p.split === 'number') split = Math.min(0.8, Math.max(0.2, p.split));
      if (['split', 'code', 'preview'].includes(p.layout)) layout = p.layout;
      if (typeof p.sidebar === 'boolean') showSidebar = p.sidebar;
    } catch {}
  });
  $effect(() => {
    const p = { autosave, split, layout, sidebar: showSidebar };
    try {
      localStorage.setItem(PREFS, JSON.stringify(p));
    } catch {}
  });

  // ── file tree ────────────────────────────────────────────────────────────────────────────
  let filter = $state('');
  const statusById = $derived(
    new Map(git.files.filter((f) => f.id).map((f) => [f.id as string, f.code.trim() || f.code]))
  );
  const nsKeys = $derived(Object.keys(data.namespaces));
  const groups = $derived.by(() => {
    const q = filter.trim().toLowerCase();
    const list = entries.filter(
      (e) => !q || `${e.project}/${e.name} ${e.title}`.toLowerCase().includes(q)
    );
    const by = new Map<string, StudioEntry[]>();
    for (const e of list) by.set(e.project, [...(by.get(e.project) ?? []), e]);
    return [...by.entries()].sort(
      ([a], [b]) =>
        Number(!nsKeys.includes(a)) - Number(!nsKeys.includes(b)) || a.localeCompare(b)
    );
  });
  let collapsed = $state<Record<string, boolean>>({});

  async function refreshTree() {
    try {
      const r = await fetch('/api/studio/tree');
      if (!r.ok) return;
      const j = await r.json();
      entries = j.entries;
      git = j.git;
    } catch {}
  }

  // ── open / switch / close ────────────────────────────────────────────────────────────────
  async function openDiagram(owner: string, name: string, seed?: string) {
    const key = keyOf(owner, name);
    if (!bufs.some((b) => b.key === key)) {
      let doc: string;
      let baseSha: string | null = null;
      let saved = '';
      if (seed !== undefined) {
        doc = seed;
      } else {
        const r = await fetch(`/diagrams/${owner}/${name}/source`);
        if (!r.ok) {
          notify(`open ${key}: ${r.status}`, 'err');
          return;
        }
        const j = (await r.json()) as { source: string | null; sha: string | null; template: string | null };
        doc = j.source ?? j.template ?? '';
        saved = j.source ?? '';
        baseSha = j.sha;
      }
      bufs.push({
        key, owner, name, doc, saved, baseSha,
        svg: null, error: null, diagnostics: [], renderMs: null,
        rendering: false, saving: false, conflict: false, line: 1
      });
    }
    activate(key);
  }

  async function activate(key: string) {
    activeKey = key;
    const b = bufs.find((x) => x.key === key);
    if (!b) return;
    await tick();
    editor?.open(key, b.doc);
    editor?.setDiagnostics(b.diagnostics);
    if (!b.svg && !b.rendering) render(b);
    const url = new URL($page.url);
    url.searchParams.set('d', key);
    try {
      replaceState(url, {});
    } catch {}
  }

  function closeTab(key: string, e?: Event) {
    e?.stopPropagation();
    const i = bufs.findIndex((b) => b.key === key);
    if (i < 0) return;
    const b = bufs[i];
    if (b.doc !== b.saved && !confirm(`${key} has unsaved changes. Close anyway?`)) return;
    bufs.splice(i, 1);
    editor?.close(key);
    if (activeKey === key) {
      const next = bufs[Math.min(i, bufs.length - 1)];
      activeKey = null;
      if (next) activate(next.key);
    }
  }

  // ── preview render (debounced, never writes) ─────────────────────────────────────────────
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const seq = new Map<string, number>();

  function scheduleRender(b: Buf, ms = 300) {
    clearTimeout(timers.get(b.key));
    timers.set(b.key, setTimeout(() => render(b), ms));
  }

  async function render(b: Buf) {
    const n = (seq.get(b.key) ?? 0) + 1;
    seq.set(b.key, n);
    b.rendering = true;
    const t0 = performance.now();
    try {
      const r = await fetch('/api/studio/render', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ owner: b.owner, source: b.doc })
      });
      if (seq.get(b.key) !== n) return; // superseded by a newer keystroke
      if (r.status === 429) {
        scheduleRender(b, 500);
        return;
      }
      if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
      const j = (await r.json()) as PreviewResult;
      b.renderMs = Math.round(performance.now() - t0);
      if (j.ok) {
        b.svg = j.svg;
        b.error = null;
        b.diagnostics = [];
      } else {
        b.error = j.error;
        b.diagnostics = j.diagnostics;
      }
      if (b.key === activeKey) editor?.setDiagnostics(b.diagnostics);
    } catch (e) {
      if (seq.get(b.key) === n) b.error = String(e);
    } finally {
      if (seq.get(b.key) === n) b.rendering = false;
    }
  }

  // ── editing hooks ────────────────────────────────────────────────────────────────────────
  const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();

  function onchange(key: string, doc: string) {
    const b = bufs.find((x) => x.key === key);
    if (!b) return;
    b.doc = doc;
    scheduleRender(b);
    if (autosave && b.baseSha !== null) {
      clearTimeout(saveTimers.get(key));
      saveTimers.set(key, setTimeout(() => save(b), 1200));
    }
  }

  function oncursor(key: string, line: number) {
    const b = bufs.find((x) => x.key === key);
    if (!b) return;
    b.line = line;
    if (key === activeKey) preview?.highlight(idAtLine(b.doc, line));
  }

  function onpick(id: string) {
    if (!active) return;
    const line = findDeclaration(active.doc, id);
    if (line) editor?.gotoLine(line);
    else notify(`couldn't find "${id}" in the source`, 'err');
  }

  // ── save / conflict ──────────────────────────────────────────────────────────────────────
  async function save(b: Buf | null = active, force = false) {
    if (!b || b.saving) return;
    clearTimeout(saveTimers.get(b.key));
    b.saving = true;
    const doc = b.doc;
    try {
      const r = await fetch(`/diagrams/${b.owner}/${b.name}/source`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(force ? { source: doc } : { source: doc, baseSha: b.baseSha })
      });
      if (r.status === 409) {
        b.conflict = true;
        notify(`${b.key} changed on disk`, 'err');
        return;
      }
      if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
      const j = (await r.json()) as { ok: boolean; error?: string; sha: string };
      b.saved = doc;
      b.baseSha = j.sha;
      b.conflict = false;
      if (j.ok) notify(`saved ${b.key}`);
      else notify(`saved ${b.key} — render failed, last good SVG kept`, 'err');
      refreshTree();
    } catch (e) {
      notify(`save failed: ${e}`, 'err');
    } finally {
      b.saving = false;
    }
  }

  async function reloadFromDisk(b: Buf) {
    const r = await fetch(`/diagrams/${b.owner}/${b.name}/source`);
    if (!r.ok) return notify(`reload failed: ${r.status}`, 'err');
    const j = (await r.json()) as { source: string | null; sha: string | null };
    b.doc = b.saved = j.source ?? '';
    b.baseSha = j.sha;
    b.conflict = false;
    editor?.reset(b.key, b.doc);
    render(b);
  }

  // ── new / rename / duplicate / delete ────────────────────────────────────────────────────
  let dialog = $state<null | { kind: 'new' | 'rename' | 'duplicate'; owner: string; name: string; from?: Buf }>(null);
  let dialogErr = $state('');

  function openDialog(kind: 'new' | 'rename' | 'duplicate', from?: Buf) {
    dialogErr = '';
    dialog = {
      kind,
      owner: from?.owner ?? (active?.owner ?? 'ideas'),
      name: from ? (kind === 'duplicate' ? `${from.name}-copy` : from.name) : '',
      from
    };
  }

  async function submitDialog() {
    if (!dialog) return;
    const { kind, owner, name, from } = dialog;
    if (!SEG.test(name)) return (dialogErr = 'lowercase letters, digits and - only');
    const key = keyOf(owner, name);
    if (entries.some((e) => keyOf(e.project, e.name) === key) || bufs.some((b) => b.key === key))
      return (dialogErr = `${key} already exists`);
    if (kind === 'new') {
      dialog = null;
      await openDiagram(owner, name); // seeds the server template; first Save creates the file
      return;
    }
    if (!from) return;
    if (kind === 'duplicate') {
      dialog = null;
      await openDiagram(owner, name, from.doc);
      const b = bufs.find((x) => x.key === key);
      if (b) await save(b);
      return;
    }
    // rename: needs the file on disk; unsaved edits travel with the buffer
    if (from.baseSha === null) {
      // never saved — just re-key the buffer
      const old = from.key;
      Object.assign(from, { owner, name, key });
      editor?.rekey(old, key, from.doc);
      dialog = null;
      activate(key);
      return;
    }
    const r = await fetch('/api/studio/rename', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ from: { owner: from.owner, name: from.name }, to: { owner, name } })
    });
    if (!r.ok) return (dialogErr = `${r.status} ${await r.text()}`);
    const old = from.key;
    Object.assign(from, { owner, name, key });
    // the moved file equals what was on disk; keep unsaved edits in the buffer
    const src = await fetch(`/diagrams/${owner}/${name}/source`).then((x) => x.json());
    from.baseSha = src.sha;
    from.saved = src.source ?? '';
    editor?.rekey(old, key, from.doc);
    dialog = null;
    activate(key);
    refreshTree();
    notify(`renamed ${old} → ${key}`);
  }

  async function remove(b: Buf) {
    if (!confirm(`Delete ${b.key}? This removes the .d2 source and its rendered SVG.`)) return;
    if (b.baseSha !== null) {
      const r = await fetch(`/diagrams/${b.owner}/${b.name}/source`, { method: 'DELETE' });
      if (!r.ok) return notify(`delete failed: ${r.status}`, 'err');
    }
    b.saved = b.doc; // don't prompt on close
    closeTab(b.key);
    refreshTree();
    notify(`deleted ${b.key}`);
  }

  // ── git: diff + commit ───────────────────────────────────────────────────────────────────
  let diff = $state<string | null>(null);
  async function showDiff() {
    if (!active) return;
    if (diff !== null) return (diff = null);
    const r = await fetch(`/api/studio/git/diff?owner=${active.owner}&name=${active.name}`);
    diff = r.ok ? ((await r.json()).diff as string) || '(no changes vs HEAD)' : `error ${r.status}`;
  }

  let commitOpen = $state(false);
  let prUrl = $state<string | null>(null);
  let commitMsg = $state('');
  let committing = $state(false);
  function openCommit() {
    const ids = [...new Set(git.files.map((f) => f.id).filter(Boolean))] as string[];
    commitMsg ||= `docs(diagrams): update ${ids.slice(0, 4).join(', ')}${ids.length > 4 ? ` +${ids.length - 4}` : ''}`;
    commitOpen = true;
  }
  async function commit() {
    committing = true;
    try {
      const r = await fetch('/api/studio/git/commit', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message: commitMsg })
      });
      const j = r.ok ? await r.json() : { ok: false, error: `${r.status} ${await r.text()}` };
      if (j.ok) {
        if (j.pushError) notify(`committed ${j.sha} locally, but publishing failed: ${j.pushError}`, 'err');
        else if (j.prUrl) {
          prUrl = j.prUrl;
          notify(`committed ${j.sha} and pushed — merge the PR to publish`);
        } else notify(`committed ${j.sha} on ${git.branch}`);
        commitOpen = false;
        commitMsg = '';
        diff = null;
      } else notify(j.error, 'err');
      refreshTree();
    } finally {
      committing = false;
    }
  }

  // ── snippets toolbar ─────────────────────────────────────────────────────────────────────
  // repo-link snippet defaults to the active diagram's own project when it is one
  const linkTarget = $derived(
    active && data.projects.includes(active.owner) ? active.owner : (data.projects[0] ?? 'atlas')
  );
  const SNIPS = $derived([
    { label: 'Node', text: 'node: Label' },
    { label: 'Edge', text: 'a -> b: label' },
    { label: 'Container', text: 'group: Group {\n  child: Child\n}' },
    { label: 'Repo link', text: `${linkTarget}: ${linkTarget} {link: repo:${linkTarget}}` },
    { label: 'Planned', text: 'style.stroke-dash: 3' },
    { label: 'Store', text: 'db: Database {shape: cylinder}' }
  ]);

  // ── splitter ─────────────────────────────────────────────────────────────────────────────
  let panes: HTMLDivElement | undefined = $state();
  function startSplit(e: PointerEvent) {
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const moveFn = (ev: PointerEvent) => {
      if (!panes) return;
      const r = panes.getBoundingClientRect();
      split = Math.min(0.8, Math.max(0.2, (ev.clientX - r.left) / r.width));
    };
    const upFn = () => {
      el.removeEventListener('pointermove', moveFn);
      el.removeEventListener('pointerup', upFn);
    };
    el.addEventListener('pointermove', moveFn);
    el.addEventListener('pointerup', upFn);
  }

  // ── global keys + lifecycle ──────────────────────────────────────────────────────────────
  function onkey(e: KeyboardEvent) {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key === 's') {
      e.preventDefault();
      save();
    } else if (mod && e.key === 'p') {
      e.preventDefault();
      showSidebar = true;
      tick().then(() => filterInput?.focus());
    } else if (mod && e.key === 'b') {
      e.preventDefault();
      showSidebar = !showSidebar;
    } else if (e.key === 'Escape') {
      dialog = null;
      commitOpen = false;
    }
  }

  function beforeunload(e: BeforeUnloadEvent) {
    if (dirtyCount) e.preventDefault();
  }

  onMount(() => {
    const d = $page.url.searchParams.get('d');
    const m = d && /^([^/]+)\/([^/]+)$/.exec(d);
    if (m && SEG.test(m[1].replace(/^_/, '')) && SEG.test(m[2].replace(/^_/, ''))) openDiagram(m[1], m[2]);
    else if (entries[0]) openDiagram(entries[0].project, entries[0].name);
    // pick up writes from other tabs / $EDITOR / agents
    const onFocus = () => refreshTree();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  });

  const statusLabel = (c: string) =>
    c === '??' ? 'U' : c.includes('D') ? 'D' : c.includes('A') ? 'A' : c.includes('M') ? 'M' : c;
</script>

<svelte:window onkeydown={onkey} onbeforeunload={beforeunload} />
<svelte:head><title>atlas studio{active ? ` — ${active.key}` : ''}</title></svelte:head>

<header class="top">
  <a class="brand" href="/diagrams" title="back to atlas">atlas</a>
  <span class="crumb">studio</span>
  <button class="icon" type="button" title="toggle files (⌘B)" onclick={() => (showSidebar = !showSidebar)}>☰</button>
  <div class="seg" role="group" aria-label="layout">
    {#each [['code', 'Code'], ['split', 'Split'], ['preview', 'Preview']] as [k, l]}
      <button type="button" class:on={layout === k} onclick={() => (layout = k as typeof layout)}>{l}</button>
    {/each}
  </div>
  <span class="grow"></span>
  <label class="tog" title="save automatically 1.2s after you stop typing (existing files only)">
    <input type="checkbox" bind:checked={autosave} /> autosave
  </label>
  {#if git.available}
    <span class="branch" class:prot={git.protectedBranch} title={git.protectedBranch ? 'default branch — commits are disabled; branch first' : 'current branch'}>
      ⎇ {git.branch}
    </span>
    {#if prUrl}<a class="btn sm ghost" href={prUrl} target="_blank" rel="noopener">Open PR ↗</a>{/if}
    <button class="btn" type="button" disabled={!git.files.length} onclick={openCommit}>
      Commit{git.files.length ? ` (${git.files.length})` : ''}
    </button>
  {/if}
</header>

<div class="body">
  {#if showSidebar}
    <aside class="side">
      <div class="side-head">
        <input
          bind:this={filterInput}
          bind:value={filter}
          placeholder="Filter diagrams (⌘P)"
          aria-label="filter diagrams"
          onkeydown={(e) => {
            if (e.key === 'Enter' && groups[0]) openDiagram(groups[0][1][0].project, groups[0][1][0].name);
          }}
        />
        <button class="btn sm" type="button" onclick={() => openDialog('new')} title="new diagram">＋</button>
      </div>
      <div class="tree">
        {#each groups as [owner, list] (owner)}
          <div class="grp">
            <button class="grp-h" type="button" onclick={() => (collapsed[owner] = !collapsed[owner])}>
              <span class="car">{collapsed[owner] && !filter ? '▸' : '▾'}</span>
              <span class:ns={nsKeys.includes(owner)}>{owner}</span>
              <span class="n">{list.length}</span>
            </button>
            {#if !collapsed[owner] || filter}
              {#each list as e (e.name)}
                {@const k = keyOf(e.project, e.name)}
                {@const st = statusById.get(k)}
                {@const open = bufs.find((b) => b.key === k)}
                <button
                  class="file"
                  type="button"
                  class:active={k === activeKey}
                  title={e.title}
                  onclick={() => openDiagram(e.project, e.name)}
                >
                  <span class="fname">{e.name}</span>
                  {#if open && open.doc !== open.saved}<span class="dot" title="unsaved">●</span>{/if}
                  {#if e.unrendered}<span class="warn" title="no successful render yet">!</span>{/if}
                  {#if st}<span class="gst g-{statusLabel(st)}" title="git: {st}">{statusLabel(st)}</span>{/if}
                </button>
              {/each}
            {/if}
          </div>
        {/each}
        {#each bufs.filter((b) => b.baseSha === null) as b (b.key)}
          <button class="file new" type="button" class:active={b.key === activeKey} onclick={() => activate(b.key)}>
            <span class="fname">{b.key}</span><span class="dot" title="not saved yet">●</span>
          </button>
        {/each}
      </div>
    </aside>
  {/if}

  <section class="work">
    <div class="tabs" role="tablist">
      {#each bufs as b (b.key)}
        <div class="tab" class:on={b.key === activeKey} role="tab" tabindex="0" aria-selected={b.key === activeKey}
          onclick={() => activate(b.key)}
          onkeydown={(e) => e.key === 'Enter' && activate(b.key)}
          onauxclick={(e) => e.button === 1 && closeTab(b.key, e)}>
          <span class="t-owner">{b.owner}/</span>{b.name}
          {#if b.doc !== b.saved}<span class="dot">●</span>{/if}
          <button class="x" type="button" aria-label="close {b.key}" onclick={(e) => closeTab(b.key, e)}>×</button>
        </div>
      {/each}
    </div>

    {#if active}
      <div class="toolbar">
        <button class="btn sm primary" type="button" disabled={active.saving || (active.doc === active.saved && active.baseSha !== null)} onclick={() => save()}>
          {active.saving ? 'Saving…' : active.baseSha === null ? 'Create ⌘S' : 'Save ⌘S'}
        </button>
        <span class="sep"></span>
        {#each SNIPS as s}
          <button class="btn sm ghost" type="button" title={s.text} onclick={() => editor?.insert(s.text)}>{s.label}</button>
        {/each}
        <span class="grow"></span>
        <button class="btn sm ghost" type="button" onclick={showDiff} class:on={diff !== null}>Diff</button>
        <button class="btn sm ghost" type="button" onclick={() => active && openDialog('rename', active)}>Rename</button>
        <button class="btn sm ghost" type="button" onclick={() => active && openDialog('duplicate', active)}>Duplicate</button>
        {#if active.baseSha !== null}
          <a class="btn sm ghost" href="/diagrams/{active.owner}/{active.name}" target="_blank" rel="noopener">View ↗</a>
        {/if}
        <button class="btn sm ghost danger" type="button" onclick={() => active && remove(active)}>Delete</button>
      </div>
      {#if active.conflict}
        <div class="banner">
          <b>{active.key}</b> changed on disk since you opened it (another tab, your editor, or an agent).
          <button class="btn sm" type="button" onclick={() => active && reloadFromDisk(active)}>Reload from disk</button>
          <button class="btn sm danger" type="button" onclick={() => save(active, true)}>Overwrite with mine</button>
        </div>
      {/if}
    {/if}

    <div class="panes" class:split={layout === 'split'} bind:this={panes} style="--split: {layout === 'split' ? split * 100 : layout === 'code' ? 100 : 0}%">
      <div class="pane code" class:hidden={layout === 'preview' || !active}>
        <CodeEditor bind:this={editor} projects={data.projects} {onchange} {oncursor} onsave={() => save()} />
      </div>
      {#if layout === 'split' && active}
        <div class="gutter" role="separator" aria-orientation="vertical" onpointerdown={startSplit}></div>
      {/if}
      <div class="pane prev" class:hidden={layout === 'code' || !active}>
        {#if active}
          <div class="prev-tools">
            <button class="btn sm ghost" type="button" onclick={() => preview?.fit()}>Fit</button>
            <button class="btn sm ghost" type="button" onclick={() => preview?.actual()}>100%</button>
            <button class="btn sm ghost" type="button" onclick={() => preview?.zoom(1.25)}>＋</button>
            <button class="btn sm ghost" type="button" onclick={() => preview?.zoom(0.8)}>−</button>
            <span class="hint">click a node → jump to source · drag to pan · ⌘-click opens links</span>
          </div>
          {#key active.key}
            <Preview bind:this={preview} svg={active.svg} stale={!!active.error} {onpick} />
          {/key}
          {#if active.error}
            <div class="errs" role="alert">
              {#each active.diagnostics.length ? active.diagnostics : [{ line: 0, col: 0, message: active.error }] as d}
                <button type="button" class="err" disabled={!d.line} onclick={() => editor?.gotoLine(d.line)}>
                  {#if d.line}<span class="pos">{d.line}:{d.col}</span>{/if}{d.message}
                </button>
              {/each}
            </div>
          {/if}
        {/if}
      </div>
      {#if !active}
        <div class="welcome">
          <h2>Diagram studio</h2>
          <p>Open a diagram from the left, or <button class="link" type="button" onclick={() => openDialog('new')}>create one</button>.</p>
          <p class="hint">
            The preview renders live as you type and writes nothing. <b>Save</b> writes
            <code>diagrams/&lt;owner&gt;/&lt;name&gt;.d2</code> plus its SVG in the checkout this server
            runs from, and <b>Commit</b> commits only the diagram paths on the current branch. Nothing is
            ever pushed.
          </p>
        </div>
      {/if}
    </div>

    {#if diff !== null && active}
      <div class="diff">
        <div class="diff-h">diff vs HEAD — {active.key}.d2 <button class="x" type="button" onclick={() => (diff = null)}>×</button></div>
        <pre>{#each diff.split('\n') as l}<span class:add={l.startsWith('+') && !l.startsWith('+++')} class:del={l.startsWith('-') && !l.startsWith('---')} class:hunk={l.startsWith('@@')}>{l}
</span>{/each}</pre>
      </div>
    {/if}

    <footer class="status">
      {#if active}
        <span>Ln {active.line}</span>
        <span class:bad={!!active.error} class:good={!active.error && !!active.svg}>
          {active.rendering ? 'rendering…' : active.error ? `✗ ${active.diagnostics.length || 1} error${active.diagnostics.length > 1 ? 's' : ''}` : active.svg ? `✓ rendered${active.renderMs ? ` ${active.renderMs}ms` : ''}` : ''}
        </span>
        <span>{active.baseSha === null ? 'new — not on disk' : active.doc !== active.saved ? 'unsaved' : 'saved'}</span>
      {/if}
      <span class="grow"></span>
      {#if dirtyCount}<span class="warnc">{dirtyCount} unsaved</span>{/if}
      <span>D2 · {entries.length} diagrams</span>
    </footer>
  </section>
</div>

{#if dialog}
  <div class="modal-bg" role="presentation" onclick={(e) => e.target === e.currentTarget && (dialog = null)}>
    <form class="modal" onsubmit={(e) => (e.preventDefault(), submitDialog())}>
      <h3>{dialog.kind === 'new' ? 'New diagram' : dialog.kind === 'rename' ? `Rename / move ${dialog.from?.key}` : `Duplicate ${dialog.from?.key}`}</h3>
      <label>Owner
        <select bind:value={dialog.owner}>
          {#each data.owners as o}<option value={o.value}>{o.label}</option>{/each}
        </select>
      </label>
      <label>Name
        <!-- svelte-ignore a11y_autofocus -->
        <input bind:value={dialog.name} placeholder="architecture" autofocus pattern="[a-z0-9][a-z0-9-]*" />
      </label>
      <p class="hint">→ <code>diagrams/{dialog.owner}/{dialog.name || '…'}.d2</code></p>
      {#if dialogErr}<p class="bad">{dialogErr}</p>{/if}
      <div class="row">
        <button class="btn" type="button" onclick={() => (dialog = null)}>Cancel</button>
        <button class="btn primary" type="submit">{dialog.kind === 'new' ? 'Create' : dialog.kind === 'rename' ? 'Rename' : 'Duplicate'}</button>
      </div>
    </form>
  </div>
{/if}

{#if commitOpen}
  <div class="modal-bg" role="presentation" onclick={(e) => e.target === e.currentTarget && (commitOpen = false)}>
    <form class="modal wide" onsubmit={(e) => (e.preventDefault(), commit())}>
      <h3>Commit diagram changes on <code>{git.branch}</code></h3>
      {#if git.protectedBranch}
        <p class="bad">This is the default branch. Studio commits are disabled here — create a branch in the checkout first.</p>
      {/if}
      {#if dirtyCount}<p class="warnc">{dirtyCount} open tab{dirtyCount > 1 ? 's have' : ' has'} unsaved edits — only saved files are committed.</p>{/if}
      <ul class="files">
        {#each git.files as f}<li><span class="gst g-{statusLabel(f.code)}">{statusLabel(f.code)}</span> {f.path}</li>{/each}
      </ul>
      <textarea bind:value={commitMsg} rows="4" aria-label="commit message"></textarea>
      {#if git.push}
        <p class="hint">Commits only <code>diagrams/</code>, <code>data/diagrams/</code> and <code>data/diagrams.json</code>, pushes <code>{git.branch}</code> and opens (or updates) a PR into <code>{git.push.base}</code>. Merging the PR publishes the change.</p>
      {:else}
        <p class="hint">Commits only <code>diagrams/</code>, <code>data/diagrams/</code> and <code>data/diagrams.json</code>. Never pushes.</p>
      {/if}
      <div class="row">
        <button class="btn" type="button" onclick={() => (commitOpen = false)}>Cancel</button>
        <button class="btn primary" type="submit" disabled={committing || git.protectedBranch || !commitMsg.trim()}>{committing ? 'Committing…' : git.push ? 'Commit & push' : 'Commit'}</button>
      </div>
    </form>
  </div>
{/if}

{#if toast}<div class="toast t-{toast.kind}" role="status">{toast.msg}</div>{/if}

<style>
  .top {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    padding: 0.4rem 0.8rem;
    border-bottom: 1px solid var(--border);
    background: var(--panel);
    flex: none;
  }
  .brand {
    font-weight: 700;
    color: var(--text);
  }
  .crumb {
    color: var(--muted);
    font-size: 0.85rem;
  }
  .grow {
    flex: 1;
  }
  .icon {
    background: none;
    border: 1px solid transparent;
    color: var(--muted);
    cursor: pointer;
    font-size: 1rem;
    border-radius: 6px;
  }
  .icon:hover {
    border-color: var(--border);
  }
  .seg {
    display: inline-flex;
    border: 1px solid var(--border);
    border-radius: 7px;
    overflow: hidden;
  }
  .seg button {
    background: none;
    border: none;
    color: var(--muted);
    padding: 0.2rem 0.6rem;
    cursor: pointer;
    font: inherit;
    font-size: 0.8rem;
  }
  .seg button.on {
    background: var(--accent-dim);
    color: var(--text);
  }
  .tog {
    font-size: 0.8rem;
    color: var(--muted);
    display: flex;
    gap: 0.3rem;
    align-items: center;
  }
  .branch {
    font-size: 0.78rem;
    font-family: ui-monospace, monospace;
    color: var(--muted);
    border: 1px solid var(--border);
    border-radius: 999px;
    padding: 0.1rem 0.55rem;
  }
  .branch.prot {
    color: var(--warn);
    border-color: var(--warn);
  }
  .btn:disabled {
    opacity: 0.45;
    cursor: default;
  }
  .btn.sm {
    padding: 0.18rem 0.5rem;
    font-size: 0.78rem;
    border-radius: 6px;
  }
  .btn.ghost {
    background: none;
    border-color: transparent;
    color: var(--muted);
  }
  .btn.ghost:hover,
  .btn.ghost.on {
    color: var(--text);
    border-color: var(--border);
  }
  .btn.primary {
    background: var(--accent-dim);
    border-color: var(--accent);
  }
  .danger {
    color: var(--bad) !important;
  }
  .body {
    flex: 1;
    display: flex;
    min-height: 0;
  }
  .side {
    width: 250px;
    flex: none;
    display: flex;
    flex-direction: column;
    border-right: 1px solid var(--border);
    background: var(--panel);
    min-height: 0;
  }
  .side-head {
    display: flex;
    gap: 0.35rem;
    padding: 0.5rem;
  }
  .side-head input {
    flex: 1;
    min-width: 0;
    background: var(--bg);
    border: 1px solid var(--border);
    color: var(--text);
    border-radius: 6px;
    padding: 0.25rem 0.5rem;
    font: inherit;
    font-size: 0.82rem;
  }
  .tree {
    overflow: auto;
    flex: 1;
    padding-bottom: 1rem;
  }
  .grp-h,
  .file {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    width: 100%;
    background: none;
    border: none;
    color: var(--muted);
    font: inherit;
    font-size: 0.8rem;
    text-align: left;
    cursor: pointer;
    padding: 0.14rem 0.6rem;
  }
  .grp-h {
    font-weight: 600;
    margin-top: 0.2rem;
  }
  .grp-h .ns {
    color: #c4a7ff;
  }
  .grp-h .n {
    margin-left: auto;
    font-weight: 400;
    font-size: 0.7rem;
  }
  .car {
    width: 0.8em;
  }
  .file {
    padding-left: 1.7rem;
    color: var(--text);
  }
  .file:hover {
    background: var(--panel-2);
  }
  .file.active {
    background: var(--accent-dim);
  }
  .file.new {
    padding-left: 0.6rem;
    color: var(--warn);
  }
  .fname {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .dot {
    color: var(--warn);
    font-size: 0.65rem;
  }
  .warn {
    color: var(--bad);
    font-weight: 700;
  }
  .gst {
    font-family: ui-monospace, monospace;
    font-size: 0.7rem;
    font-weight: 700;
  }
  .g-M {
    color: var(--warn);
  }
  .g-U,
  .g-A {
    color: var(--good);
  }
  .g-D {
    color: var(--bad);
  }
  .work {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }
  .tabs {
    display: flex;
    overflow-x: auto;
    background: var(--bg);
    border-bottom: 1px solid var(--border);
    flex: none;
    min-height: 2rem;
  }
  .tab {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.3rem 0.4rem 0.3rem 0.75rem;
    font-size: 0.8rem;
    color: var(--muted);
    border-right: 1px solid var(--border);
    cursor: pointer;
    white-space: nowrap;
  }
  .tab.on {
    background: var(--panel);
    color: var(--text);
    box-shadow: inset 0 2px 0 var(--accent);
  }
  .t-owner {
    color: var(--muted);
  }
  .x {
    background: none;
    border: none;
    color: var(--muted);
    cursor: pointer;
    font-size: 0.95rem;
    line-height: 1;
    border-radius: 4px;
  }
  .x:hover {
    background: var(--panel-2);
    color: var(--text);
  }
  .toolbar,
  .prev-tools {
    display: flex;
    align-items: center;
    gap: 0.2rem;
    padding: 0.3rem 0.5rem;
    border-bottom: 1px solid var(--border);
    background: var(--panel);
    flex: none;
    flex-wrap: wrap;
  }
  .sep {
    width: 1px;
    height: 1.1rem;
    background: var(--border);
    margin: 0 0.3rem;
  }
  .banner {
    display: flex;
    gap: 0.6rem;
    align-items: center;
    padding: 0.45rem 0.8rem;
    background: color-mix(in srgb, var(--warn) 14%, var(--panel));
    border-bottom: 1px solid var(--warn);
    font-size: 0.82rem;
  }
  .panes {
    flex: 1;
    display: flex;
    min-height: 0;
    position: relative;
  }
  .pane {
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .pane.code {
    flex: 0 0 var(--split);
  }
  .pane.prev {
    flex: 1;
    position: relative;
  }
  .pane.code > :global(*) {
    flex: 1;
  }
  .pane.hidden {
    display: none;
  }
  .prev-tools {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    z-index: 2;
    background: color-mix(in srgb, var(--panel) 85%, transparent);
    backdrop-filter: blur(4px);
  }
  .prev-tools .hint {
    margin-left: auto;
  }
  .gutter {
    width: 5px;
    cursor: col-resize;
    background: var(--border);
    flex: none;
  }
  .gutter:hover {
    background: var(--accent-dim);
  }
  .errs {
    position: absolute;
    left: 0.6rem;
    right: 0.6rem;
    bottom: 1.8rem;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    max-height: 40%;
    overflow: auto;
    z-index: 2;
  }
  .err {
    text-align: left;
    background: color-mix(in srgb, var(--bad) 16%, var(--panel));
    border: 1px solid var(--bad);
    border-radius: 6px;
    color: var(--text);
    font: inherit;
    font-size: 0.78rem;
    padding: 0.35rem 0.6rem;
    cursor: pointer;
    white-space: pre-wrap;
  }
  .err:disabled {
    cursor: default;
  }
  .pos {
    font-family: ui-monospace, monospace;
    color: var(--bad);
    margin-right: 0.5rem;
  }
  .welcome {
    position: absolute;
    inset: 0;
    display: grid;
    place-content: center;
    text-align: center;
    max-width: 560px;
    margin: auto;
    padding: 1rem;
  }
  .link {
    background: none;
    border: none;
    color: var(--accent);
    cursor: pointer;
    font: inherit;
    padding: 0;
  }
  .diff {
    flex: 0 0 32%;
    display: flex;
    flex-direction: column;
    border-top: 1px solid var(--border);
    background: var(--panel);
    min-height: 0;
  }
  .diff-h {
    display: flex;
    justify-content: space-between;
    padding: 0.25rem 0.7rem;
    font-size: 0.78rem;
    color: var(--muted);
    border-bottom: 1px solid var(--border);
  }
  .diff pre {
    margin: 0;
    padding: 0.4rem 0.7rem;
    overflow: auto;
    font-size: 0.78rem;
    flex: 1;
  }
  .diff .add {
    color: var(--good);
    background: color-mix(in srgb, var(--good) 8%, transparent);
  }
  .diff .del {
    color: var(--bad);
    background: color-mix(in srgb, var(--bad) 8%, transparent);
  }
  .diff .hunk {
    color: #c4a7ff;
  }
  .status {
    display: flex;
    gap: 1rem;
    padding: 0.18rem 0.8rem;
    font-size: 0.74rem;
    color: var(--muted);
    border-top: 1px solid var(--border);
    background: var(--panel);
    flex: none;
  }
  .good {
    color: var(--good);
  }
  .bad {
    color: var(--bad);
  }
  .warnc {
    color: var(--warn);
  }
  .hint {
    color: var(--muted);
    font-size: 0.78rem;
  }
  .modal-bg {
    position: fixed;
    inset: 0;
    background: #0008;
    display: grid;
    place-items: center;
    z-index: 20;
  }
  .modal {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 1rem 1.2rem;
    width: min(420px, calc(100vw - 2rem));
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }
  .modal.wide {
    width: min(620px, calc(100vw - 2rem));
  }
  .modal h3 {
    margin: 0;
    font-size: 1rem;
  }
  .modal label {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    font-size: 0.8rem;
    color: var(--muted);
  }
  .modal input,
  .modal select,
  .modal textarea {
    background: var(--bg);
    border: 1px solid var(--border);
    color: var(--text);
    border-radius: 6px;
    padding: 0.35rem 0.5rem;
    font: inherit;
    font-size: 0.85rem;
  }
  .modal .row {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
  .files {
    margin: 0;
    padding: 0.4rem 0.6rem;
    list-style: none;
    max-height: 180px;
    overflow: auto;
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 6px;
    font-family: ui-monospace, monospace;
    font-size: 0.76rem;
  }
  .toast {
    position: fixed;
    right: 1rem;
    bottom: 2rem;
    padding: 0.5rem 0.8rem;
    border-radius: 8px;
    font-size: 0.82rem;
    background: var(--panel-2);
    border: 1px solid var(--border);
    z-index: 30;
    max-width: 480px;
    white-space: pre-wrap;
  }
  .t-ok {
    border-color: var(--good);
  }
  .t-err {
    border-color: var(--bad);
  }
  @media (max-width: 800px) {
    .side {
      position: absolute;
      z-index: 10;
      top: 2.6rem;
      bottom: 0;
      box-shadow: 4px 0 16px #0008;
    }
    .pane.code {
      flex-basis: 100%;
    }
    .panes.split .pane.prev {
      display: none;
    }
    .gutter {
      display: none;
    }
  }
</style>

<script lang="ts">
  // CodeMirror 6 host. One EditorView; each open tab keeps its own EditorState (so undo history
  // and selection survive tab switches). CodeMirror is imported dynamically — never during SSR.
  import { onMount } from 'svelte';
  import type { EditorState as ES } from '@codemirror/state';
  import type { EditorView as EV } from '@codemirror/view';
  import type { Diagnostic } from './types';

  let {
    projects,
    onchange,
    oncursor,
    onsave
  }: {
    projects: string[];
    onchange: (key: string, doc: string) => void;
    oncursor: (key: string, line: number) => void;
    onsave: () => void;
  } = $props();

  let host: HTMLDivElement;
  let view: EV | undefined;
  let cm: typeof import('./cm') | undefined;
  const states = new Map<string, ES>();
  let active: string | null = null;
  let pending: { key: string; doc: string } | null = null;
  let ready = $state(false);

  onMount(() => {
    let destroyed = false;
    import('./cm').then((m) => {
      if (destroyed) return;
      cm = m;
      view = new m.EditorView({ parent: host });
      ready = true;
      if (pending) open(pending.key, pending.doc);
    });
    return () => {
      destroyed = true;
      view?.destroy();
    };
  });

  function makeState(key: string, doc: string): ES {
    if (!cm) throw new Error('editor not loaded');
    return cm.createState(doc, {
      projects: () => projects,
      onDoc: (d) => onchange(key, d),
      onCursor: (l) => oncursor(key, l),
      onSave: () => onsave()
    });
  }

  /** Show tab `key` (creating its state from `doc` the first time). */
  export function open(key: string, doc: string) {
    if (!view || !cm) {
      pending = { key, doc };
      return;
    }
    if (active && active !== key) states.set(active, view.state);
    let st = states.get(key);
    if (!st) {
      st = makeState(key, doc);
      states.set(key, st);
    }
    active = key;
    view.setState(st);
    view.focus();
  }

  /** Replace a tab's whole document (reload from disk) — resets its history. */
  export function reset(key: string, doc: string) {
    states.delete(key);
    if (active === key) {
      active = null;
      open(key, doc);
    }
  }

  export function close(key: string) {
    states.delete(key);
    if (active === key) active = null;
  }

  /** Re-key a tab after rename, keeping its state. */
  export function rekey(from: string, to: string, doc: string) {
    const st = active === from && view ? view.state : states.get(from);
    states.delete(from);
    if (active === from) active = null;
    if (st) states.set(to, makeState(to, st.doc.toString()));
    open(to, doc);
  }

  export function gotoLine(line: number) {
    if (!view || !cm) return;
    cm.gotoLine(view, line);
  }

  export function setDiagnostics(diags: Diagnostic[]) {
    if (!view || !cm) return;
    cm.showDiagnostics(view, diags);
  }

  export function insert(text: string) {
    if (!view || !cm) return;
    cm.insertAtCursor(view, text);
  }
</script>

<div class="cm-host" bind:this={host} class:loading={!ready}>
  {#if !ready}<p class="ld">loading editor…</p>{/if}
</div>

<style>
  .cm-host {
    height: 100%;
    min-height: 0;
    overflow: hidden;
    position: relative;
  }
  .cm-host :global(.cm-editor) {
    height: 100%;
  }
  .ld {
    color: var(--muted);
    padding: 1rem;
    font-size: 0.85rem;
  }
</style>

<script lang="ts">
  import Caption from '$lib/components/Caption.svelte';
  import { diagramSrc, onDiagramUpdate } from '$lib/diagramHmr';

  // A diagram card: thumbnail <img> (cheap — galleries show dozens) linking to the interactive
  // viewer at /diagrams/<project>/<name>, where the SVG is inlined and node links are clickable.
  let {
    project,
    name,
    title,
    caption = '',
    v,
    links = [],
    editable = false,
    showMeta = true,
    showOwner = false
  }: {
    project: string;
    name: string;
    title: string;
    caption?: string;
    v: string;
    links?: string[];
    editable?: boolean;
    showMeta?: boolean;
    showOwner?: boolean;
  } = $props();

  // Live overrides pushed by the dev hot reload / editor; undefined → server-rendered props.
  let liveV = $state<string | undefined>();
  let liveTitle = $state<string | undefined>();
  let liveCaption = $state<string | undefined>();
  let err = $state<string | null>(null);

  const ver = $derived(liveV ?? v);

  /** Let a parent (the editor) push a fresh render result without HMR. */
  export function update(u: { v: string; title?: string; caption?: string } | { error: string }) {
    if ('error' in u) err = u.error;
    else {
      err = null;
      liveV = u.v;
      liveTitle = u.title;
      liveCaption = u.caption;
    }
  }

  $effect(() =>
    onDiagramUpdate(project, name, (u) => {
      if (u.ok && u.v) update({ v: u.v, title: u.title, caption: u.caption });
      else if (!u.ok) update({ error: u.error ?? 'render failed' });
    })
  );
</script>

<figure class="diagram">
  <div class="frame" class:stale={err}>
    <a href="/diagrams/{project}/{name}" title="open interactive viewer">
      <img src={diagramSrc(project, name, ver)} alt={liveTitle ?? title} loading="lazy" />
    </a>
    {#if err}<pre class="err" role="alert">{err}</pre>{/if}
  </div>
  {#if showMeta}
    <figcaption>
      <a class="title" href="/diagrams/{project}/{name}">{liveTitle ?? title}</a>
      {#if showOwner}<span class="owner">· {project}</span>{/if}
      {#if liveCaption ?? caption}<span class="cap"><Caption text={liveCaption ?? caption} /></span>{/if}
      <span class="actions">
        {#if links.length}<span class="nlinks" title={links.join(', ')}>↗ {links.length}</span>{/if}
        {#if editable}<a class="edit" href="/diagrams/{project}/{name}/edit">edit ✎</a>{/if}
      </span>
    </figcaption>
  {/if}
</figure>

<style>
  .diagram {
    margin: 0;
  }
  .frame {
    position: relative;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 0.75rem;
    overflow: hidden;
  }
  .frame.stale img {
    opacity: 0.45;
  }
  /* d2 SVGs carry only a viewBox, so they stretch to the card width — cap tall/narrow ones
     and letterbox them instead (the viewer shows full size). */
  img {
    display: block;
    width: 100%;
    height: auto;
    max-height: 640px;
    object-fit: contain;
    margin: 0 auto;
  }
  .err {
    position: absolute;
    left: 0.75rem;
    right: 0.75rem;
    bottom: 0.75rem;
    margin: 0;
    padding: 0.6rem 0.75rem;
    background: color-mix(in srgb, var(--bad) 14%, var(--panel));
    border: 1px solid var(--bad);
    border-radius: 6px;
    color: var(--text);
    font-size: 0.8rem;
    white-space: pre-wrap;
  }
  figcaption {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.6rem;
    align-items: baseline;
    margin-top: 0.45rem;
    font-size: 0.85rem;
  }
  .title {
    font-weight: 600;
    color: var(--text);
  }
  .owner,
  .cap,
  .nlinks {
    color: var(--muted);
  }
  .cap {
    width: 100%;
  }
  .actions {
    display: flex;
    gap: 0.7rem;
    margin-left: auto;
    font-size: 0.8rem;
  }
</style>

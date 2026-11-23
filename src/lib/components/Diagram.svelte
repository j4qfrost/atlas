<script lang="ts">
  import { diagramSrc, onDiagramUpdate } from '$lib/diagramHmr';

  let {
    project,
    name,
    title,
    caption = '',
    v,
    editable = false,
    showMeta = true
  }: {
    project: string;
    name: string;
    title: string;
    caption?: string;
    v: string;
    editable?: boolean;
    showMeta?: boolean;
  } = $props();

  // Live overrides pushed by the dev hot-reload; undefined → use the server-rendered props.
  let liveV = $state<string | undefined>();
  let liveTitle = $state<string | undefined>();
  let liveCaption = $state<string | undefined>();
  let err = $state<string | null>(null);

  const ver = $derived(liveV ?? v);
  const capParts = $derived((liveCaption ?? caption) ? (liveCaption ?? caption).split('`') : []);

  $effect(() =>
    onDiagramUpdate(project, name, (u) => {
      if (u.ok) {
        err = null;
        liveV = u.v;
        liveTitle = u.title;
        liveCaption = u.caption;
      } else {
        // keep the last good render visible; overlay the d2 diagnostics
        err = u.error ?? 'render failed';
      }
    })
  );
</script>

<figure class="diagram">
  <div class="frame" class:stale={err}>
    <a href={diagramSrc(project, name, ver)} target="_blank" rel="noreferrer" title="open full size">
      <img src={diagramSrc(project, name, ver)} alt={liveTitle ?? title} loading="lazy" />
    </a>
    {#if err}<pre class="err" role="alert">{err}</pre>{/if}
  </div>
  {#if showMeta}
    <figcaption>
      <strong>{liveTitle ?? title}</strong>
      {#if capParts.length}
        <!-- `backticked` spans in a caption render as inline code -->
        <span
          >{#each capParts as part, i}{#if i % 2}<code>{part}</code>{:else}{part}{/if}{/each}</span
        >
      {/if}
      {#if editable}<a class="edit" href="/diagrams/{project}/{name}/edit">edit ✎</a>{/if}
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
    overflow: auto;
  }
  .frame.stale img {
    opacity: 0.45;
  }
  /* d2 SVGs carry only a viewBox, so they stretch to the card width — cap tall/narrow ones
     and letterbox them instead (open full size via the link). */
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
  figcaption span {
    color: var(--muted);
  }
  .edit {
    margin-left: auto;
    font-size: 0.8rem;
  }
</style>

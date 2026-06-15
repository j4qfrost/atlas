<script lang="ts">
  import SocialHead from '$lib/components/SocialHead.svelte';

  let { data } = $props();
  let copied = $state(false);

  function fmtDate(iso: string): string {
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
      ? ''
      : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(location.href);
      copied = true;
      setTimeout(() => (copied = false), 1500);
    } catch {
      copied = false;
    }
  }
</script>

<svelte:head><title>atlas — {data.report.title}</title></svelte:head>
<SocialHead title={data.report.title} description="A published report from the ~/Projects workspace." type="article" />

<a class="back" href="/reports">← reports</a>

<header class="head">
  <div>
    <h1>{data.report.title}</h1>
    <p class="when">updated {fmtDate(data.report.updated)}</p>
  </div>
  <button class="btn" type="button" onclick={copyLink}>
    {copied ? 'Copied ✓' : 'Copy share link'}
  </button>
</header>

<!-- Public report: operator-published markdown, marked `public: true`. -->
<article class="md">{@html data.report.html}</article>

<style>
  .back {
    color: var(--muted);
    font-size: 0.85rem;
  }
  .head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 1rem;
    margin: 0.6rem 0 1rem;
  }
  h1 {
    margin: 0;
    font-size: 1.6rem;
  }
  .when {
    color: var(--muted);
    font-size: 0.8rem;
    margin: 0.2rem 0 0;
  }
  .btn {
    white-space: nowrap;
  }
  .md {
    line-height: 1.6;
  }
  .md :global(h1),
  .md :global(h2),
  .md :global(h3) {
    line-height: 1.25;
  }
  .md :global(table) {
    border-collapse: collapse;
    margin: 1rem 0;
    display: block;
    overflow-x: auto;
  }
  .md :global(th),
  .md :global(td) {
    border: 1px solid var(--border);
    padding: 0.35rem 0.6rem;
    text-align: left;
  }
  .md :global(pre) {
    background: var(--panel);
    padding: 0.8rem;
    border-radius: 8px;
    overflow-x: auto;
  }
  .md :global(code) {
    font-family: ui-monospace, monospace;
  }
  .md :global(a) {
    color: var(--accent);
  }
</style>

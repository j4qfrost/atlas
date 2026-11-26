<script lang="ts">
  import SocialHead from '$lib/components/SocialHead.svelte';

  let { data } = $props();
  const c = $derived(data.card);

  const title = $derived(`${c.project} — ${c.stack}`);

  function fmtDuration(secs: number): string {
    if (!secs || secs <= 0) return '—';
    if (secs < 3600) return `${Math.round(secs / 60)}m`;
    const h = Math.floor(secs / 3600);
    const m = Math.round((secs % 3600) / 60);
    return m ? `${h}h ${m}m` : `${h}h`;
  }

  function fmtDate(iso: string | null): string {
    if (!iso) return '';
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
      ? ''
      : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }
</script>

<SocialHead {title} description={c.blurb} image={`/s/${data.id}/og.png`} type="article" />
<svelte:head><title>atlas — {c.project}</title></svelte:head>

<article class="card">
  <p class="eyebrow">worked on · {fmtDate(c.when)}</p>
  <h1>{c.project}</h1>
  <div class="tags">
    <span class="tag accent">{c.stack}</span>
    <span class="tag">{c.kind}</span>
    <span class="tag status status-{c.status}">{c.status}</span>
  </div>

  <p class="blurb">{c.blurb}</p>

  {#if c.domains.length}
    <div class="tags">{#each c.domains as d}<span class="tag">{d}</span>{/each}</div>
  {/if}

  <dl class="stats">
    <div><dt>activity</dt><dd>{c.tools} tool calls · {c.msgs} messages</dd></div>
    <div><dt>session</dt><dd>{fmtDuration(c.durationSecs)}</dd></div>
    {#if c.theme}<div><dt>theme</dt><dd>{c.theme}</dd></div>{/if}
    {#if c.plan}<div><dt>plan</dt><dd>{c.plan}</dd></div>{/if}
  </dl>

  <a class="cta" href="/project/{c.project}">Explore {c.project} on atlas →</a>
</article>

<style>
  .card {
    max-width: 640px;
    margin: 2rem auto;
    padding: 2rem;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }
  .eyebrow {
    color: var(--muted);
    font-size: 0.8rem;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    margin: 0 0 0.4rem;
  }
  h1 {
    margin: 0 0 0.8rem;
    font-size: 2rem;
  }
  .tags {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin: 0.6rem 0;
  }
  .blurb {
    font-size: 1.1rem;
    color: var(--text);
    line-height: 1.5;
    margin: 1rem 0;
  }
  .stats {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
    gap: 0.8rem;
    margin: 1.4rem 0;
    padding: 1rem 0;
    border-top: 1px solid var(--border);
    border-bottom: 1px solid var(--border);
  }
  .stats dt {
    font-size: 0.68rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--muted);
  }
  .stats dd {
    margin: 0.15rem 0 0;
    color: var(--text);
  }
  .cta {
    display: inline-block;
    margin-top: 0.6rem;
    color: var(--accent);
    font-weight: 600;
  }
</style>

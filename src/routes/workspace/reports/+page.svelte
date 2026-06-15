<script lang="ts">
  let { data } = $props();

  function fmtDate(iso: string): string {
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
      ? ''
      : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  }
</script>

<svelte:head><title>atlas — reports</title></svelte:head>

<a class="back" href="/workspace">← workspace</a>

<header class="head">
  <h1>Reports</h1>
  <p class="sub">
    Generated report artifacts — sweeps, blue-team recs, infra writeups. Internal only; never on
    the public deploy. Drop markdown into <code>reports/</code> to publish here.
  </p>
</header>

{#if data.reports.length}
  <ul class="list">
    {#each data.reports as r}
      <li>
        <a href="/workspace/reports/{r.slug}">{r.title}</a>
        <span class="when">{fmtDate(r.updated)}</span>
      </li>
    {/each}
  </ul>
{:else}
  <p class="empty">
    No reports yet. Copy a report into the reports dir
    (<code>~/Projects/atlas/reports/&lt;slug&gt;.md</code>) and it appears here.
  </p>
{/if}

<style>
  .back {
    color: var(--muted);
    font-size: 0.85rem;
  }
  .head {
    margin: 0.6rem 0 1rem;
  }
  h1 {
    margin: 0 0 0.3rem;
    font-size: 1.6rem;
  }
  .sub {
    color: var(--muted);
    font-size: 0.9rem;
    margin: 0;
    max-width: 60ch;
  }
  .list {
    list-style: none;
    padding: 0;
    margin: 0;
  }
  .list li {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 1rem;
    padding: 0.5rem 0;
    border-bottom: 1px solid var(--border);
  }
  .list a {
    color: var(--accent);
    font-weight: 600;
  }
  .when {
    color: var(--muted);
    font-size: 0.8rem;
    white-space: nowrap;
  }
  .empty {
    color: var(--muted);
  }
</style>

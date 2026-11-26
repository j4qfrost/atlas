<script lang="ts">
  let { data } = $props();
  const m = $derived(data.migration);
  const pct = $derived(Math.round((m.summary.progress ?? 0) * 100));
</script>

<svelte:head><title>atlas — ops-tracker</title></svelte:head>

<a class="back" href="/workspace">← workspace</a>
<h1>GoDaddy → Cloudflare migration</h1>

{#if !m.available}
  <p class="empty">No migration workspace found. Set <code>ATLAS_MIGRATION_DIR</code> (default
    <code>~/Projects/_ops-tracker</code>).</p>
{:else}
  <div class="summary">
    <div class="stat"><span class="n">{m.summary.total}</span><span class="l">domains</span></div>
    <div class="stat"><span class="n">{m.summary.complete}</span><span class="l">transferred</span></div>
    <div class="stat"><span class="n">{m.summary.blocked}</span><span class="l">lock-blocked</span></div>
    <div class="stat"><span class="n">{pct}%</span><span class="l">steps done</span></div>
  </div>
  <div class="bar"><div class="fill" style="width:{pct}%"></div></div>

  <h2>Domains</h2>
  <table>
    <thead>
      <tr>
        <th>Domain</th><th>Bucket</th><th>CF&nbsp;TLD</th><th>Lock</th>
        {#each m.domains[0]?.steps ?? [] as s}<th class="step">{s.label}</th>{/each}
        <th>Notes</th>
      </tr>
    </thead>
    <tbody>
      {#each m.domains as d}
        <tr>
          <td class="dom">{d.domain}</td>
          <td><span class="tag">{d.bucket}</span></td>
          <td>{d.cfSupported}</td>
          <td class:warn={d.within60dLock.toLowerCase() === 'yes' || d.within60dLock.toLowerCase() === 'likely'}>{d.within60dLock}</td>
          {#each d.steps as s}<td class="step">{s.done ? '✓' : '·'}</td>{/each}
          <td class="notes" title={d.notes}>{d.notes}</td>
        </tr>
      {/each}
    </tbody>
  </table>

  {#if m.runbookHtml}
    <h2>Runbook</h2>
    <article class="md">{@html m.runbookHtml}</article>
  {/if}
  {#if m.pilotHtml}
    <h2>Pilot</h2>
    <article class="md">{@html m.pilotHtml}</article>
  {/if}
{/if}

<style>
  .back { color: var(--muted); font-size: 0.85rem; }
  h1 { margin: 0.4rem 0 1rem; }
  h2 { font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.07em; color: var(--muted); margin-top: 2rem; }
  .empty { color: var(--muted); }
  .summary { display: flex; gap: 2rem; margin: 1rem 0 0.6rem; }
  .stat { display: flex; flex-direction: column; }
  .stat .n { font-size: 1.8rem; font-weight: 700; }
  .stat .l { color: var(--muted); font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.05em; }
  .bar { height: 8px; background: var(--accent-dim); border-radius: 4px; overflow: hidden; }
  .fill { height: 100%; background: var(--accent); }
  table { border-collapse: collapse; width: 100%; margin: 0.6rem 0; font-size: 0.85rem; }
  th, td { border: 1px solid var(--border); padding: 6px 8px; text-align: left; vertical-align: top; }
  th { color: var(--muted); font-weight: 600; }
  .step { text-align: center; }
  .dom { font-family: ui-monospace, monospace; white-space: nowrap; }
  .warn { color: var(--warn); }
  .notes { max-width: 360px; color: var(--muted); font-size: 0.8rem; }
  .md { line-height: 1.6; }
  .md :global(pre) { background: var(--panel); padding: 0.8rem; border-radius: 8px; overflow-x: auto; }
  .md :global(code) { font-family: ui-monospace, monospace; }
  .md :global(a) { color: var(--accent); }
</style>

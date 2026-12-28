<script lang="ts">
  let { data, form } = $props();

  function fmtDate(iso: string): string {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  }

  const pct = $derived(Math.round((data.migration.summary.progress ?? 0) * 100));
</script>

<svelte:head><title>atlas — workspace</title></svelte:head>

<header class="head">
  <h1>Workspace</h1>
  <p class="sub">Operational notes + trackers. Internal only — never on the public deploy.</p>
</header>

<div class="cols">
  <section class="notes">
    <div class="row">
      <h2>Notes</h2>
    </div>

    <form method="POST" action="?/create" class="newnote">
      <input name="title" placeholder="New note title…" autocomplete="off" required />
      <button class="btn" type="submit">Create</button>
    </form>
    {#if form?.message}<p class="err">{form.message}</p>{/if}

    {#if data.notes.length}
      <ul class="notelist">
        {#each data.notes as n}
          <li>
            <a href="/workspace/note/{n.slug}">{n.title}</a>
            <span class="when">{fmtDate(n.updated)}</span>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="empty">No notes yet. Create one above.</p>
    {/if}
  </section>

  <aside class="trackers">
    <h2>Trackers</h2>
    {#each data.deployments as board}
      <a class="tracker" href="/workspace/deployments/{board.slug}">
        <div class="tracker-head"><span class="t-title">{board.name} · Cloudflare</span><span class="t-pct">→</span></div>
        <div class="t-meta">Private launch checklist and read-only configuration checks.</div>
      </a>
    {/each}
    {#if data.migration.available}
      <a class="tracker" href="/workspace/migration">
        <div class="tracker-head">
          <span class="t-title">GoDaddy → Cloudflare migration</span>
          <span class="t-pct">{pct}%</span>
        </div>
        <div class="bar"><div class="fill" style="width:{pct}%"></div></div>
        <div class="t-meta">
          {data.migration.summary.complete}/{data.migration.summary.total} domains done
          {#if data.migration.summary.blocked}· {data.migration.summary.blocked} lock-blocked{/if}
        </div>
      </a>
    {:else}
      <p class="empty">Migration workspace not found (set <code>ATLAS_MIGRATION_DIR</code>).</p>
    {/if}

    <a class="tracker" href="/workspace/reports">
      <div class="tracker-head"><span class="t-title">Reports</span><span class="t-pct">→</span></div>
      <div class="t-meta">Sweeps, blue-team recs, infra writeups — shareable, internal only.</div>
    </a>
    <a class="tracker" href="/project/forge#local-qa">
      <div class="tracker-head"><span class="t-title">Local QA</span><span class="t-pct">→</span></div>
      <div class="t-meta">Terminal commands for GitNexus, sandboxed checks, and Pi review. Also on each project page.</div>
    </a>
  </aside>
</div>

<style>
  .head { margin-bottom: 1.4rem; }
  h1 { margin: 0; }
  .sub { color: var(--muted); font-size: 0.9rem; margin: 0.3rem 0 0; }
  .cols { display: grid; grid-template-columns: 1fr 320px; gap: 2rem; align-items: start; }
  h2 { font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.07em; color: var(--muted); }
  .newnote { display: flex; gap: 0.5rem; margin: 0.4rem 0 1rem; }
  .newnote input {
    flex: 1; padding: 0.5rem 0.7rem; background: var(--panel); color: var(--text);
    border: 1px solid var(--border); border-radius: 8px; font: inherit;
  }
  .err { color: var(--bad); font-size: 0.85rem; }
  .notelist { list-style: none; padding: 0; margin: 0; }
  .notelist li {
    display: flex; justify-content: space-between; align-items: baseline; gap: 1rem;
    padding: 0.5rem 0; border-bottom: 1px solid var(--border);
  }
  .when { color: var(--muted); font-size: 0.78rem; white-space: nowrap; }
  .empty { color: var(--muted); font-size: 0.9rem; }
  .tracker {
    display: block; padding: 1rem; background: var(--panel); border: 1px solid var(--border);
    border-radius: var(--radius); color: var(--text);
  }
  .tracker + .tracker { margin-top: 0.6rem; }
  .tracker-head { display: flex; justify-content: space-between; align-items: baseline; }
  .t-title { font-weight: 600; }
  .t-pct { color: var(--accent); font-variant-numeric: tabular-nums; }
  .bar { height: 6px; background: var(--accent-dim); border-radius: 3px; margin: 0.6rem 0 0.4rem; overflow: hidden; }
  .fill { height: 100%; background: var(--accent); }
  .t-meta { color: var(--muted); font-size: 0.8rem; }
  @media (max-width: 820px) { .cols { grid-template-columns: 1fr; } }
</style>

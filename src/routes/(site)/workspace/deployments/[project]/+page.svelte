<script lang="ts">
  import { enhance } from '$app/forms';
  import type { PageProps } from './$types';
  let { data, form }: PageProps = $props();
  let filter = $state('all');
  let checking = $state(false);
  const tasks = $derived(data.board.tasks);
  const done = $derived(tasks.filter(t => t.status === 'done').length);
  const blocked = $derived(tasks.filter(t => t.status === 'blocked').length);
  const visible = $derived(tasks.filter(t => filter === 'all' || (filter === 'open' ? t.status !== 'done' : t.status === filter)));
  const phases = $derived([...new Set(visible.map(t => t.phase))]);
</script>

<svelte:head><title>{data.board.name} · Deployment | Atlas</title><meta name="robots" content="noindex,nofollow" /></svelte:head>
<a href="/workspace">← Workspace</a>
<header>
  <div class="eyebrow">Owner only · Cloudflare</div>
  <h1>{data.board.name} deployment</h1>
  <p>Track the release here. Cloud changes and promotion stay in Forgejo and Arbiter.</p>
</header>
<div class="grid">
  <section aria-label="Deployment tasks">
    <div class="summary"><strong>{done} / {tasks.length} complete</strong><span class:warn={blocked > 0}>{blocked} blocked</span></div>
    <progress max={tasks.length} value={done} aria-label="Tasks completed"></progress>
    <div class="filters">
      {#each ['all','open','blocked','done'] as choice}
        <button aria-pressed={filter === choice} onclick={() => filter = choice}>{choice}</button>
      {/each}
    </div>
    {#each phases as phase}
      <h2>{phase}</h2>
      {#each visible.filter(t => t.phase === phase) as task (task.id)}
        <article class:done={task.status === 'done'} class:blocked={task.status === 'blocked'}>
          <h3>{task.title}</h3>
          <p>{task.detail}</p>
          {#if task.command}<pre><code>{task.command}</code></pre>{/if}
          <form method="POST" action="?/update" use:enhance={() => async ({update}) => update({reset: false})}>
            <input type="hidden" name="id" value={task.id} />
            {#each ['todo','blocked','done'] as status}
              <button name="status" value={status} aria-label="{task.title}: {status}" aria-pressed={status === task.status}>{status === 'todo' ? 'To do' : status}</button>
            {/each}
          </form>
        </article>
      {/each}
    {:else}<p>No matching tasks.</p>{/each}
  </section>
  <aside>
    <h2>Cloudflare checks</h2>
    <p>Read-only · no automatic sign-off</p>
    {#if !data.signedIn}
      <p>Sign in as an Atlas owner to use the API. The local checklist works without a cloud connection.</p>
    {:else}
      {#if !data.configured}<p>Set the expected database, Access apps and domains in ATLAS_CF_TARGETS on the server.</p>{/if}
      {#if data.credential}<p>Connected via {data.credential}</p>{/if}
      {#if data.canConnect && data.credential !== 'OAuth'}
        <a href="/workspace/cloudflare/connect?project={data.board.slug}" data-sveltekit-reload data-sveltekit-preload-data="off">Connect Cloudflare ↗</a>
      {:else if !data.credential}
        <p>Configure a read-only server token or private Cloudflare OAuth client. Never enter credentials in tasks.</p>
      {/if}
      {#if data.credential && data.configured}
        <form method="POST" action="?/check" use:enhance={() => { checking = true; return async ({update}) => { checking = false; await update({reset:false}); }; }}>
          <button disabled={checking}>{checking ? 'Checking…' : 'Run checks'}</button>
        </form>
      {/if}
      {#if data.credential === 'OAuth'}
        <form method="POST" action="?/disconnect"><button>Forget connection</button></form>
      {/if}
    {/if}
    {#if form?.message}<p class="warn">{form.message}</p>{/if}
    {#if form?.findings}
      <p>Checked {form.checked}</p>
      {#each form.findings as finding}
        <div class="finding"><strong>{finding.label}</strong><br/><span class:warn={finding.status !== 'match'}>{finding.detail}</span></div>
      {/each}
    {/if}
    <p>Matching metadata does not verify who can sign in, the deployed code, or the active story. Complete the browser tests separately.</p>
    <a href="https://dash.cloudflare.com/" rel="noreferrer">Cloudflare dashboard ↗</a>
  </aside>
</div>

<style>
  header { margin: 1.8rem 0; }
  h1, h3 { margin: .3rem 0; }
  h3 { font-size: 1rem; }
  h2,.eyebrow { font-size: .76rem; letter-spacing: .09em; text-transform: uppercase; color: var(--accent); }
  section h2 { margin-top: 1.6rem; }
  .grid { display:grid; grid-template-columns:minmax(0,1fr) minmax(16rem, 30%); gap:1.6rem; align-items:start; }
  article,aside { padding:1rem; background:var(--panel); border:1px solid var(--border); border-radius:var(--radius); margin-bottom:.7rem; }
  aside { position:sticky; top:5rem; overflow-wrap:anywhere; }
  p, .finding { line-height:1.5; color:var(--muted); font-size:.88rem; margin:.5rem 0 .85rem; }
  .summary,form,.filters { display:flex; gap:.45rem; flex-wrap:wrap; }
  .summary { justify-content:space-between; }
  .finding { border-top:1px solid var(--border); padding-top:.7rem; }
  progress { width:100%; height:.55rem; accent-color:var(--accent); margin:.6rem 0 1rem; }
  pre { white-space:pre-wrap; overflow-wrap:anywhere; font-size:.82rem; }
  button { color:var(--muted); border:1px solid var(--border); border-radius:6px; background:none; cursor:pointer; font:inherit; font-size:.82rem; padding:.35rem .7rem; text-transform:capitalize; }
  button:hover, button[aria-pressed=true],aside button { color:var(--accent); border-color:var(--accent); background:var(--accent-dim); }
  .done { border-left:3px solid var(--accent); }
  .blocked { border-left:3px solid var(--bad); }
  .warn { color:var(--bad); }
  aside form { margin:.65rem 0; }
  @media(max-width:800px) { .grid { grid-template-columns:minmax(0,1fr); } aside { position:static; } }
</style>

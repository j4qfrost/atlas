<script lang="ts">
  import { page } from '$app/stores';
  import { konami } from '$lib/konami';

  const onKey = konami(() => window.location.assign('/play'));

  let { data, children } = $props();
  // Internal view: Workspace + the full (private + public) Reports area. Public view: only the
  // published-reports area, and only when something is published. Both are gated server-side.
  const nav = $derived([
    { href: '/', label: 'Projects' },
    { href: '/groups', label: 'Groups' },
    { href: '/map', label: 'Map' },
    ...(data.hasDiagrams ? [{ href: '/diagrams', label: 'Diagrams' }] : []),
    ...(data.hasPlayground ? [{ href: '/playground', label: 'Playground' }] : []),
    ...(data.editor ? [{ href: '/studio', label: 'Studio' }] : []),
    { href: '/api', label: 'API' },
    ...(data.view === 'internal'
      ? [
          { href: '/workspace', label: 'Workspace' },
          { href: '/workspace/reports', label: 'Reports' },
          { href: '/resumes', label: 'Resumes' }
        ]
      : data.hasPublicReports
        ? [{ href: '/reports', label: 'Reports' }]
        : []),
    // internal keeps the full /resumes set above; everyone else gets the curated public one
    ...(data.view !== 'internal' && data.hasPublicResume ? [{ href: '/resume', label: 'Resume' }] : [])
  ]);
</script>

<svelte:window onkeydown={onKey} />

<div class="shell">
  <header>
    <a class="brand" href="/">atlas</a>
    <nav>
      {#each nav as item}
        <a href={item.href} class:active={$page.url.pathname === item.href}>{item.label}</a>
      {/each}
    </nav>
    {#if data.auth}
      {#if data.auth.user}
        <form method="POST" action="/auth/logout" class="who">
          {#if data.auth.user.avatar}<img src={data.auth.user.avatar} alt="" width="20" height="20" />{/if}
          <span title="signed in with {data.auth.user.provider}">{data.auth.user.login}</span>
          <button class="linkish" type="submit">sign out</button>
        </form>
      {:else}
        <a class="signin" href="/login?to={encodeURIComponent(data.auth.here)}">sign in</a>
      {/if}
    {:else}
      <span class="view" class:public={data.view === 'public'}>{data.view}</span>
    {/if}
  </header>
  <main>
    {@render children()}
  </main>
  <footer>
    <span>atlas — a map of <code>~/Projects</code></span>
    <span>{data.view === 'internal' ? 'internal hub' : data.shared ? 'shared with you via Forgejo' : 'public showcase'}</span>
  </footer>
</div>

<style>
  .who {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    font-size: 0.82rem;
    color: var(--muted);
  }
  .who img {
    border-radius: 50%;
  }
  .linkish {
    background: none;
    border: none;
    padding: 0;
    color: var(--accent);
    cursor: pointer;
    font: inherit;
  }
  .signin {
    font-size: 0.82rem;
    color: var(--muted);
  }
</style>

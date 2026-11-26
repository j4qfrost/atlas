<script lang="ts">
  import { page } from '$app/stores';

  let { data, children } = $props();
  // Internal view: Workspace + the full (private + public) Reports area. Public view: only the
  // published-reports area, and only when something is published. Both are gated server-side.
  const nav = $derived([
    { href: '/', label: 'Projects' },
    { href: '/groups', label: 'Groups' },
    ...(data.hasDiagrams ? [{ href: '/diagrams', label: 'Diagrams' }] : []),
    ...(data.editor ? [{ href: '/studio', label: 'Studio' }] : []),
    ...(data.view === 'internal'
      ? [
          { href: '/workspace', label: 'Workspace' },
          { href: '/workspace/reports', label: 'Reports' },
          { href: '/resumes', label: 'Resumes' }
        ]
      : data.hasPublicReports
        ? [{ href: '/reports', label: 'Reports' }]
        : [])
  ]);
</script>

<div class="shell">
  <header>
    <a class="brand" href="/">atlas</a>
    <nav>
      {#each nav as item}
        <a href={item.href} class:active={$page.url.pathname === item.href}>{item.label}</a>
      {/each}
    </nav>
    <span class="view" class:public={data.view === 'public'}>{data.view}</span>
  </header>
  <main>
    {@render children()}
  </main>
  <footer>
    <span>atlas — a map of <code>~/Projects</code></span>
    <span>{data.view === 'public' ? 'public showcase' : 'internal hub'}</span>
  </footer>
</div>

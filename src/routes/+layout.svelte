<script lang="ts">
  import './app.css';
  import { page } from '$app/stores';

  let { data, children } = $props();
  // Workspace is an internal-only operational area — hide its nav entry on the public deploy.
  const nav = $derived([
    { href: '/', label: 'Projects' },
    { href: '/groups', label: 'Groups' },
    ...(data.view === 'internal' ? [{ href: '/workspace', label: 'Workspace' }] : [])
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

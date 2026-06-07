<script lang="ts">
  import type { ProjectRecord } from '$lib/types';

  let { project }: { project: ProjectRecord } = $props();
</script>

<article class="card">
  <header>
    <a class="name" href="/project/{project.name}">{project.name}</a>
    <span class="tag status status-{project.status}">{project.status}</span>
  </header>
  <p class="blurb">{project.blurb}</p>
  <div class="meta">
    <span class="tag accent">{project.stack}</span>
    <span class="tag">{project.kind}</span>
    {#each project.domains.slice(0, 3) as d}
      <span class="tag">{d}</span>
    {/each}
  </div>
  <footer>
    {#if project.group}
      <span class="group">▣ {project.group.label}</span>
    {/if}
    <a class="repo" href={project.repo.forgejo} target="_blank" rel="noreferrer">repo ↗</a>
  </footer>
</article>

<style>
  .card {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    height: 100%;
    transition: border-color 0.12s;
  }
  .card:hover {
    border-color: var(--accent-dim);
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0;
    border: none;
  }
  .name {
    font-weight: 600;
    font-size: 1.05rem;
    color: var(--text);
  }
  .blurb {
    margin: 0;
    color: var(--muted);
    font-size: 0.88rem;
    flex: 1;
    display: -webkit-box;
    -webkit-line-clamp: 4;
    line-clamp: 4;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }
  footer {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
    padding: 0;
    border: none;
    font-size: 0.78rem;
  }
  .group {
    color: var(--muted);
  }
  .status {
    text-transform: lowercase;
  }
  .status-shipped,
  .status-active {
    color: var(--good);
    border-color: var(--good);
  }
  .status-deprecated {
    color: var(--bad);
    border-color: var(--bad);
  }
  .status-planned,
  .status-scaffolded {
    color: var(--warn);
    border-color: var(--warn);
  }
</style>

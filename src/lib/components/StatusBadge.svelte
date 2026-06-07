<script lang="ts">
  import { projectStatus } from '$lib/api';
  import type { LiveStatus } from '$lib/types';

  let { name }: { name: string } = $props();

  let status = $state<LiveStatus | null>(null);
  let loading = $state(true);
  let failed = $state(false);

  $effect(() => {
    loading = true;
    failed = false;
    projectStatus(name)
      .then((s) => (status = s))
      .catch(() => (failed = true))
      .finally(() => (loading = false));
  });

  function rel(iso: string | null): string {
    if (!iso) return '';
    const then = new Date(iso).getTime();
    const days = Math.floor((Date.now() - then) / 86_400_000);
    if (days <= 0) return 'today';
    if (days === 1) return 'yesterday';
    if (days < 30) return `${days}d ago`;
    if (days < 365) return `${Math.floor(days / 30)}mo ago`;
    return `${Math.floor(days / 365)}y ago`;
  }

  const ciClass = (s: string | null) =>
    s === 'success' ? 'good' : s === 'failure' || s === 'error' ? 'bad' : s ? 'warn' : 'muted';
</script>

<div class="live">
  {#if loading}
    <span class="dot muted"></span><span class="lbl">checking…</span>
  {:else if failed}
    <span class="dot muted"></span><span class="lbl">status unavailable</span>
  {:else if status}
    {#if status.repo}
      <span class="item" title="last activity on Forgejo">
        <span class="dot good"></span>repo {rel(status.repo.last_commit_at)}
      </span>
    {:else}
      <span class="item"><span class="dot muted"></span>Forgejo offline</span>
    {/if}
    {#if status.ci}
      {#if status.ci.html_url}
        <a class="item" href={status.ci.html_url} target="_blank" rel="noreferrer" title="latest pipeline">
          <span class="dot {ciClass(status.ci.status)}"></span>CI {status.ci.status ?? 'none'}
        </a>
      {:else}
        <span class="item"><span class="dot {ciClass(status.ci.status)}"></span>CI {status.ci.status ?? 'none'}</span>
      {/if}
    {:else}
      <span class="item"><span class="dot muted"></span>CI offline</span>
    {/if}
  {/if}
</div>

<style>
  .live {
    display: flex;
    flex-wrap: wrap;
    gap: 0.8rem;
    font-size: 0.82rem;
    color: var(--muted);
  }
  .item {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    color: var(--muted);
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    display: inline-block;
    background: var(--muted);
  }
  .dot.good {
    background: var(--good);
  }
  .dot.bad {
    background: var(--bad);
  }
  .dot.warn {
    background: var(--warn);
  }
  .dot.muted {
    background: var(--border);
  }
</style>

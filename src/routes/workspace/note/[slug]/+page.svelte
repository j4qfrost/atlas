<script lang="ts">
  import { enhance } from '$app/forms';

  let { data, form } = $props();
  let editing = $state(false);
  // Seeded + reset from the loaded note whenever it changes (incl. initial load).
  let draft = $state('');
  $effect(() => {
    draft = data.note.markdown;
  });
</script>

<svelte:head><title>atlas — {data.note.title}</title></svelte:head>

<a class="back" href="/workspace">← workspace</a>

<header class="head">
  <h1>{data.note.title}</h1>
  <div class="actions">
    {#if editing}
      <button class="btn" type="button" onclick={() => { editing = false; draft = data.note.markdown; }}>Cancel</button>
    {:else}
      <button class="btn" type="button" onclick={() => (editing = true)}>Edit</button>
    {/if}
  </div>
</header>
{#if form?.saved}<p class="ok">Saved ✓</p>{/if}
{#if form?.message}<p class="err">{form.message}</p>{/if}

{#if editing}
  <form
    method="POST"
    action="?/save"
    use:enhance={() => async ({ update }) => { await update({ reset: false }); editing = false; }}
  >
    <textarea name="markdown" bind:value={draft} spellcheck="false"></textarea>
    <div class="actions"><button class="btn primary" type="submit">Save</button></div>
  </form>
{:else}
  <!-- Internal-only surface, content authored by the operator — rendered markdown is trusted. -->
  <article class="md">{@html data.note.html}</article>
{/if}

<style>
  .back { color: var(--muted); font-size: 0.85rem; }
  .head { display: flex; justify-content: space-between; align-items: center; gap: 1rem; margin: 0.6rem 0 0.4rem; }
  h1 { margin: 0; font-size: 1.6rem; }
  .ok { color: var(--good); font-size: 0.85rem; }
  .err { color: var(--bad); font-size: 0.85rem; }
  textarea {
    width: 100%; min-height: 60vh; padding: 1rem; background: var(--panel); color: var(--text);
    border: 1px solid var(--border); border-radius: var(--radius); font-family: ui-monospace, monospace;
    font-size: 0.9rem; line-height: 1.5; resize: vertical;
  }
  .actions { display: flex; gap: 0.5rem; margin-top: 0.6rem; }
  .btn.primary { border-color: var(--accent-dim); color: var(--accent); }
  .md { line-height: 1.6; }
  .md :global(h1), .md :global(h2), .md :global(h3) { line-height: 1.25; }
  .md :global(pre) { background: var(--panel); padding: 0.8rem; border-radius: 8px; overflow-x: auto; }
  .md :global(code) { font-family: ui-monospace, monospace; }
  .md :global(a) { color: var(--accent); }
</style>

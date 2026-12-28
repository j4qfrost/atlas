<script lang="ts">
  import { graphCommand, localQaCommands, type GraphOperation } from '$lib/localQa';

  let { checkoutPath }: { checkoutPath: string } = $props();
  const commands = $derived(localQaCommands(checkoutPath));
  let operation = $state<GraphOperation>('context');
  let symbol = $state('');
  let file = $state('');
  let ref = $state('');
  let feedback = $state('');
  const graph = $derived(graphCommand(checkoutPath, operation, symbol, file, ref));

  async function copy(label: string, command: string) {
    try {
      await navigator.clipboard.writeText(command);
      feedback = `Copied ${label}.`;
    } catch {
      feedback = 'Clipboard unavailable; select and copy the command instead.';
    }
  }
</script>

{#snippet command(label: string, value: string)}
  <div class="command">
    <code>{value}</code>
    <button class="btn" type="button" onclick={() => copy(label, value)}>Copy {label}</button>
  </div>
{/snippet}

{#if commands}
  <section id="local-qa" aria-labelledby="local-qa-title">
    <h3 id="local-qa-title">Local QA</h3>
    <p>Copy these into a terminal on a machine with Forge installed. Atlas does not run them or receive the results.</p>

    <fieldset>
      <legend>GitNexus symbol graph</legend>
      <div class="fields">
        <label>Lookup
          <select bind:value={operation}>
            <option value="context">Context: callers and callees</option>
            <option value="impact">Impact: upstream dependants</option>
          </select>
        </label>
        <label>Symbol <input bind:value={symbol} placeholder="Function or class name" /></label>
        <label>File (optional) <input bind:value={file} placeholder="Path relative to the repo" /></label>
        <label>Local Git ref (optional) <input bind:value={ref} placeholder="HEAD" /></label>
      </div>
      {#if graph}
        {@render command('graph command', graph)}
      {:else}
        <p>Enter a symbol using single-line values to build the command.</p>
      {/if}
      <p>Uses a committed snapshot, not your working tree. Verify graph results against source and tests.</p>
    </fieldset>

    <details>
      <summary>Offline sandbox smoke check</summary>
      {@render command('sandbox command', commands.sandbox)}
      <p>Replace <code>python3 --version</code> with a targeted check that needs only tools installed in the sandbox. No host home or network access.</p>
    </details>
    <details>
      <summary>Interactive Pi review</summary>
      {@render command('review command', commands.review)}
      <p>In Pi, use <code>/review uncommitted</code>, then <code>/end-review</code>. Pi runs on the host with your selected model. Use an approved local model for local-only code.</p>
    </details>
    <p>Setup: <code>~/Projects/forge/dispatch/LOCAL-QA.md</code></p>
    <p role="status" class="feedback">{feedback}</p>
  </section>
{/if}

<style>
  section {
    margin-top: 1.6rem;
    padding: 1rem;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--panel);
  }
  h3 { margin: 0; font-size: 1rem; }
  p { color: var(--muted); font-size: 0.85rem; margin: 0.55rem 0 0; }
  fieldset { margin: 0.9rem 0; border: 1px solid var(--border); border-radius: var(--radius); min-width: 0; }
  legend, summary { font-weight: 600; }
  summary { cursor: pointer; }
  details { margin: 0.75rem 0; }
  .fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr)); gap: 0.65rem; }
  label { display: grid; gap: 0.2rem; color: var(--muted); font-size: 0.8rem; }
  input, select { min-width: 0; padding: 0.35rem; color: var(--text); background: var(--panel); border: 1px solid var(--border); border-radius: 4px; font: inherit; }
  .command { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; margin-top: 0.7rem; }
  .command code { flex: 1 1 16rem; overflow-wrap: anywhere; white-space: pre-wrap; }
  .feedback:empty { margin: 0; }
</style>

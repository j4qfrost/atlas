<script lang="ts">
  import { page } from '$app/stores';
  import { curl, exampleBody, exampleValues, isTryable, requestUrl } from '$lib/apiRequest';
  import type { Method, Operation } from '$lib/apiSpec';
  import CopyButton from './CopyButton.svelte';

  let { path, method, op }: { path: string; method: Method; op: Operation } = $props();

  // svelte-ignore state_referenced_locally
  let values = $state(exampleValues(path, op));
  // svelte-ignore state_referenced_locally
  let body = $state(exampleBody(path, op));
  let busy = $state(false);
  let result = $state<{ ok: boolean; line: string; text: string } | null>(null);

  const tryable = $derived(isTryable(method, path));
  const url = $derived(requestUrl(path, op, values));
  const command = $derived(curl(method, $page.url.origin + url, body));

  async function send(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    const start = performance.now();
    try {
      const res = await fetch(url, {
        method: method.toUpperCase(),
        headers: { accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body || undefined
      });
      let text = await res.text();
      try {
        text = JSON.stringify(JSON.parse(text), null, 2);
      } catch {
        /* not JSON: show as is */
      }
      const ms = Math.round(performance.now() - start);
      result = { ok: res.ok, line: `${res.status} ${res.statusText} · ${ms} ms`, text };
    } catch {
      result = { ok: false, line: 'Request failed', text: 'Could not reach the server. Try again.' };
    }
    busy = false;
  }
</script>

{#if tryable}
  <h4>Try it</h4>
  <form onsubmit={send}>
    {#each Object.keys(values) as name}
      <label>{name} <input bind:value={values[name]} required autocomplete="off" spellcheck="false" /></label>
    {/each}
    {#if op.requestBody}
      <label class="wide">JSON body <textarea rows="2" bind:value={body} spellcheck="false"></textarea></label>
    {/if}
    <button class="btn send" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send request'}</button>
  </form>
{/if}

<div class="code">
  <pre>{command}</pre>
  <CopyButton text={command} label="Copy curl" />
</div>

<div aria-live="polite">
  {#if result}
    <p class="status" class:ok={result.ok}>{result.line}</p>
    <div class="code">
      <pre class="response">{result.text}</pre>
      <CopyButton text={result.text} what="response" />
    </div>
  {/if}
</div>

<style>
  h4 {
    margin: 0.8rem 0 0.3rem;
  }
  form {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
    align-items: end;
    margin-bottom: 0.6rem;
  }
  label {
    display: grid;
    gap: 0.2rem;
    font-size: 0.8rem;
    color: var(--muted);
  }
  .wide {
    flex: 1 1 100%;
  }
  input,
  textarea {
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 0.4rem 0.6rem;
    color: var(--text);
    font: inherit;
    font-family: ui-monospace, 'SF Mono', Menlo, monospace;
    max-width: 100%;
  }
  .send {
    border-color: var(--accent);
  }
  .status {
    margin: 0.6rem 0 0.3rem;
    color: var(--bad);
  }
  .status.ok {
    color: var(--good);
  }
  .response {
    max-height: 20rem;
  }
</style>

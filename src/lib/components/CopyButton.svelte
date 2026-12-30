<script lang="ts">
  let { text, label = 'Copy', what }: { text: string; label?: string; what?: string } = $props();
  let state = $state<'idle' | 'copied' | 'failed'>('idle');
  let timer: ReturnType<typeof setTimeout>;

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      state = 'copied';
    } catch {
      state = 'failed'; // clipboard needs https and permission
    }
    clearTimeout(timer);
    timer = setTimeout(() => (state = 'idle'), 1800);
  }
</script>

<button class="btn" type="button" onclick={copy} aria-label={what && state === 'idle' ? `${label} ${what}` : undefined}>
  <span aria-live="polite">{state === 'copied' ? 'Copied ✓' : state === 'failed' ? 'Copy failed' : label}</span>
</button>

<style>
  .btn {
    font-size: 0.8rem;
    padding: 0.25rem 0.6rem;
    white-space: nowrap;
  }
</style>

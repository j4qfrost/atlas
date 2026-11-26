<script lang="ts">
  // Renders `backticked` spans in a diagram caption as inline code.
  let { text }: { text: string } = $props();
  const parts = $derived(text ? text.split('`') : []);
</script>

{#each parts as part, i}{#if i % 2}<code>{part}</code>{:else}{part}{/if}{/each}

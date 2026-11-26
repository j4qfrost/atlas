<script lang="ts">
  // Full-viewport tool layout (no centered shell / footer). Pages here own the whole window.
  let { children } = $props();
</script>

<div class="app">{@render children()}</div>

<style>
  .app {
    height: 100vh;
    height: 100dvh;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
</style>

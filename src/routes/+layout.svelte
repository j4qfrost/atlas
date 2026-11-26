<script lang="ts">
  // Root layout: global tokens only. Two route groups sit under it —
  //   (site)/  the content site (centered shell: header nav, footer)
  //   (app)/   full-viewport tools (the diagram studio) — internal + editing only
  import './app.css';

  let { children } = $props();
</script>

{@render children()}

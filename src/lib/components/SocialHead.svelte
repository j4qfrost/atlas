<script lang="ts">
  // Emits Open Graph + Twitter card tags so a link unfurls into a preview on Discord/LinkedIn.
  // Crawlers need ABSOLUTE urls, so we resolve everything against a base: the configured
  // PUBLIC_ATLAS_BASE if set, else the request origin (correct once adapter-node trusts the
  // reverse-proxy host headers). Pages keep owning their own <title>; this only adds meta.
  import { page } from '$app/stores';
  import { env } from '$env/dynamic/public';

  let {
    title,
    description,
    image = '/og-default.png',
    type = 'website'
  }: { title: string; description: string; image?: string; type?: string } = $props();

  const base = $derived((env.PUBLIC_ATLAS_BASE || $page.url.origin).replace(/\/+$/, ''));
  const canonical = $derived(`${base}${$page.url.pathname}`);
  const imageUrl = $derived(image.startsWith('http') ? image : `${base}${image}`);
</script>

<svelte:head>
  <meta property="og:title" content={title} />
  <meta property="og:description" content={description} />
  <meta property="og:type" content={type} />
  <meta property="og:url" content={canonical} />
  <meta property="og:image" content={imageUrl} />
  <meta property="og:site_name" content="atlas" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content={title} />
  <meta name="twitter:description" content={description} />
  <meta name="twitter:image" content={imageUrl} />
</svelte:head>

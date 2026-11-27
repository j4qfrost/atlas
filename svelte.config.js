import adapter from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** @type {import('@sveltejs/kit').Config} */
const config = {
  preprocess: vitePreprocess(),
  kit: {
    adapter: adapter({ out: 'build' }),
    alias: { $lib: 'src/lib' },
    // Page CSP (the other hardening headers are set in src/lib/server/securityHeaders.ts).
    // 'auto' nonces SvelteKit's inline hydration scripts; no other script runs on any page.
    // style-src keeps 'unsafe-inline' for the inlined D2 SVG <style> blocks, CodeMirror and Svelte
    // style attributes — kit adds no nonce to a directive that has it, so it stays effective.
    // img-src allows https: only for signed-in avatars (Forgejo / GitHub / Discord CDNs).
    csp: {
      mode: 'auto',
      directives: {
        'default-src': ['self'],
        'script-src': ['self'],
        'style-src': ['self', 'unsafe-inline'],
        'img-src': ['self', 'data:', 'blob:', 'https:'],
        'font-src': ['self', 'data:'],
        'connect-src': ['self'],
        'object-src': ['none'],
        'base-uri': ['self'],
        'form-action': ['self'],
        'frame-ancestors': ['none']
      }
    }
  }
};

export default config;

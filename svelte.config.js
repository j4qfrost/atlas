import adapter from '@sveltejs/adapter-node';
import { dataRoot } from './scripts/data-root.mjs';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** @type {import('@sveltejs/kit').Config} */
const config = {
  preprocess: vitePreprocess(),
  kit: {
    adapter: adapter({ out: 'build' }),
    // $data: the portfolio's data/ folder, sample or real (scripts/data-root.mjs)
    alias: { $lib: 'src/lib', $data: `${dataRoot(import.meta.dirname)}/data` },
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

import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';
import { d2HotReload } from './scripts/vite-plugin-d2.mjs';

export default defineConfig({
  // d2HotReload is dev-only (apply: 'serve'): re-renders diagrams/**/*.d2 on save + pushes HMR.
  plugins: [d2HotReload(), sveltekit()],
  // @resvg/resvg-js loads a native .node binary — keep it external so Rollup never tries to bundle
  // it into the server build; adapter-node resolves it from node_modules at runtime.
  ssr: { external: ['@resvg/resvg-js'] },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.{test,spec}.{js,ts}']
  },
  server: { port: 5800, strictPort: false }
});

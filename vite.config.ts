import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [sveltekit()],
  // @resvg/resvg-js loads a native .node binary — keep it external so Rollup never tries to bundle
  // it into the server build; adapter-node resolves it from node_modules at runtime.
  ssr: { external: ['@resvg/resvg-js'] },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.{test,spec}.{js,ts}']
  },
  server: { port: 5800, strictPort: false }
});

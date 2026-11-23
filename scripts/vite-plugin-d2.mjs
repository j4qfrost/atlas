// Dev-only D2 hot reload. Watches diagrams/**/*.d2; on save it re-renders through the shared
// pipeline (scripts/diagrams.mjs) and pushes a custom HMR event so <Diagram> swaps the image in
// place — no page reload, scroll + editor state survive. Render errors are pushed too; the
// component overlays them on the last good render.
//
// The rendered SVGs + manifest are read by the server via fs (never imported), so writing them
// does not touch Vite's module graph and cannot trigger a full reload.
//
// Event: 'atlas:diagram' → { project, name, ok, error?, title?, caption?, v? }

import { readdirSync } from 'node:fs';
import { SRC_DIR, parseSourcePath, removeSource, renderSource, staleSources } from './diagrams.mjs';

const EVENT = 'atlas:diagram';

/** @returns {import('vite').Plugin} */
export function d2HotReload() {
  return {
    name: 'atlas-d2-hot-reload',
    apply: 'serve',
    async configureServer(server) {
      const log = server.config.logger;
      const send = (data) => server.ws.send({ type: 'custom', event: EVENT, data });

      const render = async (project, name) => {
        const t0 = performance.now();
        let r;
        try {
          r = await renderSource(project, name);
        } catch (e) {
          // never let a render failure take down the dev server
          r = { ok: false, error: String(e) };
        }
        if (r.missing) return; // removed while queued — the unlink handler reports it
        const ms = Math.round(performance.now() - t0);
        if (r.ok) {
          log.info(`[d2] ${project}/${name} rendered (${ms}ms)`, { timestamp: true });
          send({
            project,
            name,
            ok: true,
            title: r.title,
            caption: r.caption,
            v: r.svgSha.slice(0, 12)
          });
        } else {
          log.warn(`[d2] ${project}/${name}: ${r.error}`, { timestamp: true });
          send({ project, name, ok: false, error: r.error });
        }
      };

      // Debounce per file: editors often emit several change events per save.
      const timers = new Map();
      const onFile = (abs, kind) => {
        const id = parseSourcePath(abs);
        if (!id) return;
        const key = `${id.project}/${id.name}`;
        clearTimeout(timers.get(key));
        timers.set(
          key,
          setTimeout(() => {
            timers.delete(key);
            if (kind === 'unlink') {
              removeSource(id.project, id.name).then(() =>
                send({ ...id, ok: false, removed: true, error: 'source deleted' })
              );
            } else render(id.project, id.name);
          }, 60)
        );
      };

      try {
        readdirSync(SRC_DIR);
      } catch {
        log.warn('[d2] no diagrams/ directory — hot reload idle');
      }
      server.watcher.add(SRC_DIR);
      server.watcher.on('add', (f) => onFile(f, 'add'));
      server.watcher.on('change', (f) => onFile(f, 'change'));
      server.watcher.on('unlink', (f) => onFile(f, 'unlink'));

      // Catch up on anything edited while the dev server was down.
      for (const s of await staleSources()) render(s.project, s.name);
    }
  };
}

// Client side of the dev-only D2 hot reload (scripts/vite-plugin-d2.mjs). In a production build
// `import.meta.hot` is undefined, so this is a no-op and tree-shakes away.

export interface DiagramUpdate {
  project: string;
  name: string;
  ok: boolean;
  error?: string;
  removed?: boolean;
  title?: string;
  caption?: string;
  /** new svgSha prefix — swap into the <img> ?v= to refetch */
  v?: string;
}

/** Subscribe to render results for one diagram; returns an unsubscribe for $effect cleanup. */
export function onDiagramUpdate(
  project: string,
  name: string,
  cb: (u: DiagramUpdate) => void
): () => void {
  const hot = import.meta.hot;
  if (!hot) return () => {};
  const handler = (u: DiagramUpdate) => {
    if (u.project === project && u.name === name) cb(u);
  };
  hot.on('atlas:diagram', handler);
  return () => hot.off('atlas:diagram', handler);
}

export const diagramSrc = (project: string, name: string, v: string) =>
  `/diagrams/${encodeURIComponent(project)}/${encodeURIComponent(name)}.svg?v=${v}`;

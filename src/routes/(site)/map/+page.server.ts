import { type Constellation, buildConstellation } from '$lib/constellation';
import { loadProjects } from '$lib/server/data';
import { loadEmbeddings } from '$lib/server/embeddings';

// The related-works constellation. loadProjects() is the viewer's readable, scrubbed set, so the
// map shows exactly the projects (and edges) this viewer could open anyway; the vectors are only
// compared among those names.
//
// The layout is deterministic, and loadProjects() hands back one shared array per set of grants
// (anonymous viewers all share one), so the layout is computed once per array.
const MAPS = new WeakMap<object, Constellation>();

export const load = async () => {
  const projects = loadProjects();
  let map = MAPS.get(projects);
  if (!map) {
    map = buildConstellation(projects, { vectors: await loadEmbeddings() });
    MAPS.set(projects, map);
  }
  return { map };
};

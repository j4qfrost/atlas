import { buildConstellation } from '$lib/constellation';
import { loadProjects } from '$lib/server/data';
import { loadEmbeddings } from '$lib/server/embeddings';

// The related-works constellation. loadProjects() is the viewer's readable, scrubbed set, so the
// map shows exactly the projects (and edges) this viewer could open anyway; the vectors are only
// compared among those names.
export const load = async () => ({
  map: buildConstellation(loadProjects(), { vectors: await loadEmbeddings() })
});

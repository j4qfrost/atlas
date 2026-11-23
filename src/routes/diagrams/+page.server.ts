import { loadProjects } from '$lib/server/data';
import { editorEnabled, listDiagrams } from '$lib/server/diagrams';

export const load = async () => ({
  diagrams: await listDiagrams(),
  editable: editorEnabled(),
  // for the dev-only "new diagram" picker
  projects: editorEnabled() ? loadProjects().map((p) => p.name) : []
});

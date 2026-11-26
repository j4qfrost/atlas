import { NAMESPACES, diagramOwners, editorEnabled, listDiagrams } from '$lib/server/diagrams';

export const load = async () => ({
  diagrams: await listDiagrams(),
  namespaces: NAMESPACES,
  editable: editorEnabled(),
  // for the "new diagram" picker (namespaces first, then every visible project)
  owners: editorEnabled() ? diagramOwners() : []
});

import {
  NAMESPACES,
  canEdit,
  diagramOwners,
  editorEnabled,
  listDiagrams
} from '$lib/server/diagrams';

export const load = async () => ({
  // per diagram: can this viewer edit its owner (Forgejo write on the repo)?
  diagrams: (await listDiagrams()).map((d) => ({ ...d, editable: canEdit(d.project) })),
  namespaces: NAMESPACES,
  editable: editorEnabled(),
  // for the "new diagram" picker: owners this viewer can write, namespaces first
  owners: editorEnabled() ? diagramOwners() : []
});

import { loadProjects } from '$lib/server/data';
import { NAMESPACES, assertEditable, diagramOwners, studioEntries } from '$lib/server/diagrams';
import { gitState } from '$lib/server/studioGit';

// The diagram studio: a full web editor over diagrams/ (tabs, D2-aware editor, live preview with
// click-to-source, rename/duplicate/delete, git diff + commit). Open to anyone with Forgejo write
// access on at least one owner, on an instance that can save; the tree, owner picker and every
// write are further limited to the owners they can write. assertEditable() 404s otherwise.
export const load = async () => {
  await assertEditable();
  return {
    entries: await studioEntries(),
    git: await gitState(),
    owners: diagramOwners(),
    namespaces: NAMESPACES,
    projects: loadProjects().map((p) => p.name)
  };
};

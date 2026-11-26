import { loadProjects } from '$lib/server/data';
import { NAMESPACES, assertEditable, diagramOwners, studioEntries } from '$lib/server/diagrams';
import { gitState } from '$lib/server/studioGit';

// The diagram studio: a full web editor over diagrams/ (tabs, D2-aware editor, live preview with
// click-to-source, rename/duplicate/delete, git diff + commit). Internal + editing-enabled only —
// assertEditable() 404s on the public view and on read-only deploys.
export const load = async () => {
  assertEditable();
  return {
    entries: await studioEntries(),
    git: await gitState(),
    owners: diagramOwners(),
    namespaces: NAMESPACES,
    projects: loadProjects().map((p) => p.name)
  };
};

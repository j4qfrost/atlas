import { loadProjects } from '$lib/server/data';
import { listDiagrams } from '$lib/server/diagrams';
import { playgroundAssets } from '$lib/server/playground';

// D2 playground: everything renders in the visitor's browser (see $lib/server/playground). The
// page only lists what this viewer could already open — visible diagrams to start from (their
// comment-stripped .d2), and project names for autocompletion.
export const load = async () => {
  const assets = await playgroundAssets();
  return {
    version: assets?.version ?? null,
    diagrams: (await listDiagrams()).map((d) => ({
      id: `${d.project}/${d.name}`,
      title: d.title
    })),
    projects: loadProjects().map((p) => p.name)
  };
};

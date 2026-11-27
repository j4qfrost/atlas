import { autolinkSvg } from '$lib/diagramAutolink';
import { repoSlug } from '$lib/server/access';
import { currentAccess, findProject, loadProjects } from '$lib/server/data';
import {
  NAMESPACES,
  diagramsFor,
  canEdit,
  findDiagram,
  isNamespace,
  readDiagramSvg
} from '$lib/server/diagrams';
import { error } from '@sveltejs/kit';

// The interactive viewer: the SVG is inlined so node links (Forgejo / GitHub / atlas pages) are
// clickable, with zoom. View-gated like every diagram surface.
export const load = async ({ params }) => {
  const meta = await findDiagram(params.project, params.name);
  if (!meta) throw error(404, 'Not found');
  const owner = findProject(params.project);
  // Nodes named after a project link to its page — only projects this view can open.
  const auto = autolinkSvg(
    await readDiagramSvg(params.project, params.name),
    new Set(loadProjects().map((p) => p.name))
  );
  return {
    meta,
    svg: auto.svg,
    links: [...new Set([...(meta.links ?? []), ...auto.linked])].sort(),
    ownerLabel: isNamespace(params.project)
      ? NAMESPACES[params.project as keyof typeof NAMESPACES]
      : params.project,
    // The Forgejo link only for viewers Forgejo itself grants (the rest would hit a 404 there).
    ownerRepo: owner
      ? {
          forgejo:
            currentAccess().repo(repoSlug(owner.repo.forgejo)) !== 'none'
              ? owner.repo.forgejo
              : null,
          github: owner.repo.github
        }
      : null,
    siblings: (await diagramsFor(params.project)).filter((d) => d.name !== params.name),
    // a public project's diagram renders for anyone, so it can be embedded on other sites
    embeddable: owner?.visibility === 'public',
    editable: canEdit(params.project)
  };
};

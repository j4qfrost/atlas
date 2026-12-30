import { qaCheckoutPath } from '$lib/localQa';
import { playtestUrl } from '$lib/server/integrations/cloudflare';
import { PLAYTEST } from '$lib/server/instance';
import { boards } from '$lib/server/deployments';
import { findProject, loadProjects } from '$lib/server/data';
import { canEdit, diagramsFor, diagramsLinking } from '$lib/server/diagrams';
import { resolveNeighbors } from '$lib/views';
import { error } from '@sveltejs/kit';
import type { ProjectRecord } from '$lib/types';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals }) => {
  const project = findProject(params.name);
  if (!project) throw error(404, `no project named "${params.name}" in this view`);

  const byName = new Map(loadProjects().map((p: ProjectRecord) => [p.name, p]));
  const neighbors = resolveNeighbors(project.neighbors, byName);
  // Hand-picked related slugs that resolve to a visible project.
  const related = project.related
    .map((n) => byName.get(n))
    .filter((p): p is ProjectRecord => Boolean(p));

  return {
    project,
    // Only after findProject has enforced the Forgejo grant. Never serialize the target config.
    playtest:
      project.name === PLAYTEST ? { platform: 'Browser · WebGL2', url: playtestUrl() } : null,
    deploymentBoard: locals.access.owner && boards().some((board) => board.slug === project.name),
    localQaPath: locals.access.owner ? qaCheckoutPath(project.path) : null,
    neighbors,
    related,
    diagrams: await diagramsFor(project.name),
    // portfolio maps / other projects' diagrams whose nodes link to this project
    appearsIn: await diagramsLinking(project.name),
    // Forgejo write access on this project's repo (and an instance that can save)
    diagramsEditable: canEdit(project.name)
  };
};

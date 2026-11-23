import { error } from '@sveltejs/kit';
import { findProject } from '$lib/server/data';
import {
  NEW_DIAGRAM_TEMPLATE,
  assertEditable,
  diagramsFor,
  readDiagramSource
} from '$lib/server/diagrams';

export const load = async ({ params }) => {
  assertEditable(); // dev + internal only — 404 on any deploy
  const project = findProject(params.project);
  if (!project) throw error(404, `no project named "${params.project}"`);
  const source = await readDiagramSource(params.project, params.name);
  const meta = (await diagramsFor(params.project)).find((d) => d.name === params.name) ?? null;
  return {
    project: project.name,
    name: params.name,
    isNew: source === null,
    source: source ?? NEW_DIAGRAM_TEMPLATE(project.name, params.name),
    meta
  };
};

import {
  assertEditable,
  findDiagram,
  isNamespace,
  newDiagramTemplate,
  ownerVisible,
  readDiagramSource
} from '$lib/server/diagrams';
import { error } from '@sveltejs/kit';

export const load = async ({ params }) => {
  assertEditable(); // internal + (dev | ATLAS_DIAGRAMS_EDIT=1) — 404 everywhere else
  if (!ownerVisible(params.project))
    throw error(404, `no project or namespace "${params.project}"`);
  const source = await readDiagramSource(params.project, params.name);
  return {
    project: params.project,
    name: params.name,
    namespace: isNamespace(params.project),
    isNew: source === null,
    source: source ?? newDiagramTemplate(params.project, params.name),
    meta: (await findDiagram(params.project, params.name)) ?? null
  };
};

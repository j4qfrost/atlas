import { facetCounts } from '$lib/filter';
import { loadProjects } from '$lib/server/data';

export const load = () => {
  const projects = loadProjects();
  return { projects, counts: facetCounts(projects) };
};

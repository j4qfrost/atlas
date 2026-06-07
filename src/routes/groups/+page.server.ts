import { loadProjects } from '$lib/server/data';
import { buildGroups } from '$lib/views';

export const load = () => ({ groups: buildGroups(loadProjects()) });

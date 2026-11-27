import { publicResumeMeta } from '$lib/server/publicResume';
import { error } from '@sveltejs/kit';

export const load = async () => {
  const meta = await publicResumeMeta();
  if (!meta) throw error(404, 'Not found');
  return { meta };
};

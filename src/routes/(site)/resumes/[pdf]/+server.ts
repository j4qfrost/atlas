// PDF proxy — streams a tsuzuki-served resume PDF through atlas. Internal-only;
// the adapter validates the filename, so only "<variant>-resume.pdf" names resolve.

import { requireInternal } from '$lib/server/data';
import { resumePdf } from '$lib/server/integrations/tsuzuki';
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
  requireInternal();
  const result = await resumePdf(params.pdf);
  if (!result.ok) throw error(404, 'resume not available');

  return new Response(result.data, {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `inline; filename="${params.pdf}"`,
      'cache-control': 'private, max-age=300'
    }
  });
};

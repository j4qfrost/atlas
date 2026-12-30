// Dynamic OG image for a session share card. Same public-project gate as the card page; falls
// back to the static default image when the ledger is unreachable or no font is available.

import { publicProjectForRoot } from '$lib/server/data';
import { sessionById } from '$lib/server/integrations/ledger';
import { cardResponse } from '$lib/server/og';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, request }) => {
  const session = await sessionById(params.id);
  return cardResponse(
    session.ok ? publicProjectForRoot(session.data.project_root) : undefined,
    'worked on',
    request
  );
};

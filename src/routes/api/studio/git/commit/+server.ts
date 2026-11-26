import { assertSameOrigin } from '$lib/server/sameOrigin';
import { commitDiagrams } from '$lib/server/studioGit';
import { error, json } from '@sveltejs/kit';

/** { message } → commit the diagram paths on the current branch (never pushes). */
export const POST = async ({ request, url }) => {
  assertSameOrigin(request, url);
  const b = (await request.json().catch(() => null)) as { message?: unknown } | null;
  if (!b || typeof b.message !== 'string') throw error(400, 'expected { message: string }');
  return json(await commitDiagrams(b.message));
};

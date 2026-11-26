import { assertSameOrigin } from '$lib/server/sameOrigin';
import { commitDiagrams } from '$lib/server/studioGit';
import { error, json } from '@sveltejs/kit';

/** { message } → commit the diagram paths on the current branch (push mode: push + PR). */
export const POST = async ({ request, url, locals }) => {
  assertSameOrigin(request, url);
  const b = (await request.json().catch(() => null)) as { message?: unknown } | null;
  if (!b || typeof b.message !== 'string') throw error(400, 'expected { message: string }');
  // attribute the commit to the signed-in account (OAuth mode); local mode keeps git's identity
  const u = locals.user;
  const author = u
    ? { name: u.name || u.login, email: `${u.login}@users.noreply.${u.provider}.atlas` }
    : undefined;
  return json(await commitDiagrams(b.message, author));
};

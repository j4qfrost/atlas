import { assertCanEdit } from '$lib/server/diagrams';
import { redirect } from '@sveltejs/kit';

// The old single-file editor moved into the studio (/studio). Keep the URL working — bookmarks,
// "edit ✎" links in older notes, and `?new=` flows — by redirecting to the studio tab for it.
export const load = async ({ params }) => {
  await assertCanEdit(params.project, params.name); // the studio's own gate
  throw redirect(307, `/studio?d=${encodeURIComponent(`${params.project}/${params.name}`)}`);
};

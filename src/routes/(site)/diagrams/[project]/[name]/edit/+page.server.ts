import { assertEditable, ownerVisible } from '$lib/server/diagrams';
import { error, redirect } from '@sveltejs/kit';

// The old single-file editor moved into the studio (/studio). Keep the URL working — bookmarks,
// "edit ✎" links in older notes, and `?new=` flows — by redirecting to the studio tab for it.
export const load = async ({ params }) => {
  assertEditable(); // internal + (dev | ATLAS_DIAGRAMS_EDIT=1) — 404 everywhere else
  if (!ownerVisible(params.project))
    throw error(404, `no project or namespace "${params.project}"`);
  throw redirect(307, `/studio?d=${encodeURIComponent(`${params.project}/${params.name}`)}`);
};

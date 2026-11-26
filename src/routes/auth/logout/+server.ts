import { signOut } from '$lib/server/viewer';
import { redirect } from '@sveltejs/kit';

// POST only (a form button) — SvelteKit's CSRF origin check covers form posts, so another site
// can't sign you out. Drops the session and the encrypted Forgejo token; the OAuth grant itself
// stays on Forgejo (revoke it under Settings → Applications to cut atlas off entirely).
export const POST = async ({ cookies }) => {
  signOut(cookies);
  throw redirect(303, '/');
};

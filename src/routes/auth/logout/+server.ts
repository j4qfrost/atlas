import { SESSION_COOKIE } from '$lib/server/oauth';
import { redirect } from '@sveltejs/kit';

// POST only (a form button) — SvelteKit's CSRF origin check covers form posts, so another site
// can't sign you out. No provider-side logout: atlas never keeps the provider token.
export const POST = async ({ cookies }) => {
  cookies.delete(SESSION_COOKIE, { path: '/' });
  throw redirect(303, '/');
};

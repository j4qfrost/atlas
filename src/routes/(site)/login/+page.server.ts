import { authEnabled, enabledProviders, safeReturnTo } from '$lib/server/oauth';
import { error, redirect } from '@sveltejs/kit';

const MESSAGES: Record<string, string> = {
  expired: 'That sign-in attempt expired or was tampered with — try again.',
  denied: 'Sign-in was cancelled.',
  'forgejo-grant':
    'Forgejo denied access to your repository list. In Forgejo → Settings → Applications, revoke the Atlas authorization under Authorized OAuth2 Applications, then sign in again. Do not delete the application itself.',
  provider: 'The provider returned an error. Try again in a moment.',
  'not-allowed':
    'Signed in, but that account has no access here — you can still browse the public portfolio.'
};

export const load = async ({ url, locals }) => {
  if (!authEnabled()) throw error(404, 'Not found');
  const to = safeReturnTo(url.searchParams.get('to'));
  // already signed in with live grants → nothing to do here
  if (locals.user && (locals.view === 'internal' || locals.access.beyondPublic))
    throw redirect(302, to);
  const err = url.searchParams.get('error');
  return { providers: enabledProviders(), to, message: err ? (MESSAGES[err] ?? null) : null };
};

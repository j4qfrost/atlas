import { authEnabled, enabledProviders, safeReturnTo } from '$lib/server/oauth';
import { error, redirect } from '@sveltejs/kit';

const MESSAGES: Record<string, string> = {
  expired: 'That sign-in attempt expired or was tampered with — try again.',
  denied: 'Sign-in was cancelled.',
  provider: 'The provider returned an error. Try again in a moment.',
  'not-allowed':
    "Signed in, but that account isn't on this site's allowlist — you can still browse the public portfolio."
};

export const load = async ({ url, locals }) => {
  if (!authEnabled()) throw error(404, 'Not found');
  const to = safeReturnTo(url.searchParams.get('to'));
  if (locals.view === 'internal') throw redirect(302, to);
  const err = url.searchParams.get('error');
  return { providers: enabledProviders(), to, message: err ? (MESSAGES[err] ?? null) : null };
};

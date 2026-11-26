import { currentView } from '$lib/server/data';
import { authEnabled } from '$lib/server/oauth';
import { editorEnabled, listDiagrams } from '$lib/server/diagrams';
import { publicReports } from '$lib/server/workspace';

export const load = async ({ locals, url }) => ({
  view: currentView(),
  // drives the public-facing Reports nav entry — hidden when nothing is published
  hasPublicReports: (await publicReports()).length > 0,
  // Diagrams nav entry — shown when any diagram is visible in this view (or in the dev editor)
  hasDiagrams: editorEnabled() || (await listDiagrams()).length > 0,
  // Studio nav entry + edit affordances (internal view and pnpm dev / ATLAS_DIAGRAMS_EDIT=1)
  editor: editorEnabled(),
  // OAuth mode: show Sign in / the signed-in account in the header
  auth: authEnabled()
    ? {
        user: locals.user
          ? { login: locals.user.login, provider: locals.user.provider, avatar: locals.user.avatar }
          : null,
        here: url.pathname + url.search
      }
    : null
});

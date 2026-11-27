import { currentView } from '$lib/server/data';
import { authEnabled } from '$lib/server/oauth';
import { editorEnabled, listDiagrams } from '$lib/server/diagrams';
import { playgroundAssets } from '$lib/server/playground';
import { publicResumeMeta } from '$lib/server/publicResume';
import { publicReports } from '$lib/server/workspace';

export const load = async ({ locals, url }) => ({
  view: currentView(),
  // drives the public-facing Reports nav entry — hidden when nothing is published
  hasPublicReports: (await publicReports()).length > 0,
  // Resume nav entry — only once a verified public resume has been synced
  hasPublicResume: (await publicResumeMeta()) !== null,
  // Playground nav entry — only once the pinned D2 wasm is published and verified
  hasPlayground: (await playgroundAssets()) !== null,
  // Diagrams nav entry — shown when any diagram is visible in this view (or in the dev editor)
  hasDiagrams: editorEnabled() || (await listDiagrams()).length > 0,
  // Studio nav entry (Forgejo write on some owner, on an instance that can save)
  editor: editorEnabled(),
  // public view, but Forgejo grants this viewer more than the public portfolio
  shared: locals.view === 'public' && locals.access?.beyondPublic === true,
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

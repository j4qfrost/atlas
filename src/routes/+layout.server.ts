import { currentView } from '$lib/server/data';
import { editorEnabled, listDiagrams } from '$lib/server/diagrams';
import { publicReports } from '$lib/server/workspace';

export const load = async () => ({
  view: currentView(),
  // drives the public-facing Reports nav entry — hidden when nothing is published
  hasPublicReports: (await publicReports()).length > 0,
  // Diagrams nav entry — shown when any diagram is visible in this view (or in the dev editor)
  hasDiagrams: editorEnabled() || (await listDiagrams()).length > 0,
  // Studio nav entry + edit affordances (internal view and pnpm dev / ATLAS_DIAGRAMS_EDIT=1)
  editor: editorEnabled()
});

import { currentView } from '$lib/server/data';
import { publicReports } from '$lib/server/workspace';

export const load = async () => ({
  view: currentView(),
  // drives the public-facing Reports nav entry — hidden when nothing is published
  hasPublicReports: (await publicReports()).length > 0
});

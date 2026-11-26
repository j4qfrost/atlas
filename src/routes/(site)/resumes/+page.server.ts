// Resumes landing — role-tailored resume variants served by tsuzuki, proxied here.
// Internal-only: resumes are personal artifacts, never exposed on the public deploy.

import { requireInternal } from '$lib/server/data';
import { resumeManifest } from '$lib/server/integrations/tsuzuki';

export const load = async () => {
  requireInternal();
  const result = await resumeManifest();
  return {
    manifest: result.ok ? result.data : null,
    // Surfaced so the page can explain WHY there's nothing (not configured vs offline vs error).
    reason: result.ok ? null : result.reason,
    offline: result.ok ? false : result.offline === true
  };
};

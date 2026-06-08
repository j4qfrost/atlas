// GoDaddy → Cloudflare migration tracker — reads the live ~/Projects/_ops-tracker workspace.
// Internal-only.

import { requireInternal } from '$lib/server/data';
import { readMigration } from '$lib/server/workspace';

export const load = async () => {
  requireInternal();
  return { migration: await readMigration() };
};

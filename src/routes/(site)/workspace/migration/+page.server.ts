// GoDaddy → Cloudflare migration tracker — reads the live ~/Projects/_ops-tracker workspace.
// Internal-only.

import { requireOwner } from '$lib/server/data';
import { readMigration } from '$lib/server/workspace';

export const load = async () => {
  requireOwner();
  return { migration: await readMigration() };
};

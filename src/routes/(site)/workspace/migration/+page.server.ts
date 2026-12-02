// GoDaddy → Cloudflare migration tracker — reads the live ~/Projects/_ops-tracker workspace.
// Owner-only (readMigration gates).

import { readMigration } from '$lib/server/workspace';

export const load = async () => {
  return { migration: await readMigration() };
};

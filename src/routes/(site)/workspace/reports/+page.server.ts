// Reports index — a share hub for generated markdown reports (feverfew sweeps, blue-team recs,
// infra cutover writeups). Internal-only: these carry security/infra detail.

import { requireInternal } from '$lib/server/data';
import { listReports } from '$lib/server/workspace';

export const load = async () => {
  requireInternal();
  return { reports: await listReports() };
};

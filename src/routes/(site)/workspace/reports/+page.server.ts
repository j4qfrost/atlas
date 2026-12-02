// Reports index — a share hub for generated markdown reports (feverfew sweeps, blue-team recs,
// infra cutover writeups). Owner-only (listReports gates): these carry security/infra detail.

import { listReports } from '$lib/server/workspace';

export const load = async () => {
  return { reports: await listReports() };
};

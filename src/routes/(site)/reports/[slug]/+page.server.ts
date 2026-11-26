// View one PUBLIC report. Self-gates via readPublicReport: a private (or missing) report 404s
// even by exact slug, independent of ATLAS_VIEW — so this is safe on the public deploy.

import { readPublicReport } from '$lib/server/workspace';
import { error } from '@sveltejs/kit';

export const load = async ({ params }) => {
  const report = await readPublicReport(params.slug);
  if (!report) throw error(404, `no public report "${params.slug}"`);
  return { report };
};

// View one rendered report. Internal-only, read-only (reports are generated artifacts).

import { requireInternal } from '$lib/server/data';
import { readReport } from '$lib/server/workspace';
import { error } from '@sveltejs/kit';

export const load = async ({ params }) => {
  requireInternal();
  const report = await readReport(params.slug);
  if (!report) throw error(404, `no report "${params.slug}"`);
  return { report };
};

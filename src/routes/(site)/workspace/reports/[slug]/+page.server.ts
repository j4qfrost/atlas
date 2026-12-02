// View one rendered report. Owner-only (readReport gates), read-only (reports are generated artifacts).

import { readReport } from '$lib/server/workspace';
import { error } from '@sveltejs/kit';

export const load = async ({ params }) => {
  const report = await readReport(params.slug);
  if (!report) throw error(404, `no report "${params.slug}"`);
  return { report };
};

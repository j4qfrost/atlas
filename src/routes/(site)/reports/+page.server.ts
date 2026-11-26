// Public reports index — only reports marked `public: true`. Available in every view (no
// requireOwner); the per-report gate is publicReports(), so private reports never appear here.

import { publicReports } from '$lib/server/workspace';

export const load = async () => ({ reports: await publicReports() });

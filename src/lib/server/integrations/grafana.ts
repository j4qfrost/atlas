// Grafana / telemetry integration — STUB (v0.2). Will surface the energy (joules) + duration of a
// project's last build from the snowman telemetry stack, as measured by `dillweed` (RAPL CPU joules +
// amdgpu GPU power) and exported through mallow-lgtm / Mimir. Same IntegrationResult shape as the live adapters, so wiring
// it into the detail page later is drop-in.

import { type IntegrationResult, fail } from './types.js';

export interface EnergyStat {
  joules: number;
  duration_s: number;
  source: string;
}

/** Energy for a project's last build; always fails with `'stub'` (not yet implemented). */
export async function energyForProject(_name: string): Promise<IntegrationResult<EnergyStat>> {
  return fail('stub');
}

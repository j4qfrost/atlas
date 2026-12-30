// Settings that belong to one portfolio rather than to atlas (data/instance.json). Server-only.

import config from '$data/instance.json';
import type { CatalogEntry } from './mcpCatalog';

interface Instance {
  /** projects that never go public, whatever their repo says */
  confidential: string[];
  /** the private project served by /play; visible only with an actual Forgejo grant */
  playtest: string;
  /** extra entries for the /api MCP catalog; `project` limits one to that project's readers */
  mcpServers: CatalogEntry[];
  /** owner-only release checklists by project */
  releasePlans: Record<
    string,
    {
      name: string;
      tasks: { id: string; phase: string; title: string; detail: string; command?: string }[];
    }
  >;
}

export const instance = config as Instance;
export const PLAYTEST = instance.playtest;

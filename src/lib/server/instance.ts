// Settings that belong to one portfolio rather than to atlas (data/instance.json). Server-only.

import config from '$data/instance.json';

interface Instance {
  /** projects that never go public, whatever their repo says */
  confidential: string[];
  /** the private project served by /play; visible only with an actual Forgejo grant */
  playtest: string;
  /** owner-only release checklists by project */
  releasePlans: Record<
    string,
    {
      name: string;
      tasks: { id: string; phase: string; title: string; detail: string; command?: string }[];
    }
  >;
}

export const instance: Instance = config;
export const PLAYTEST = instance.playtest;

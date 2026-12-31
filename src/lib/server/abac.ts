// Who may be offered a project's MCP server. An MCP server hands a project to an agent, so the
// portfolio's ABAC policy for agents applies on top of the viewer's own Forgejo access:
//
//   subject   the viewer, from Forgejo, re-read every ATLAS_ACCESS_TTL: level on the project's repo,
//             and whether the account is `restricted`. Clearance is `elevated` for an unrestricted
//             admin of that repo, else `standard`.
//   resource  the project's ABAC attributes (data/abac.json, written by `pnpm sync`)
//   action    use this server, which may include write tools
//
// This decides what atlas offers, not what a server can do once it runs: that is up to the server's
// own mode and the token it is given. Hence a read-only decision hands out a read-only setup, and a
// server that has none is refused.

import abac from '$data/abac.json';
import { type Level, atLeast } from './access';

export interface Resource {
  secrets: string;
  agent_access: string;
  mutation: string;
  criticality: string;
}
export interface Subject {
  level: Level;
  restricted: boolean;
}
export interface Action {
  /** the server has tools that change something */
  writes: boolean;
  /** it can be started without them */
  readOnlySetup: boolean;
}
export type Decision =
  | { permit: true; mode: 'full' | 'read-only' }
  | { permit: false; reason: string };

const deny = (reason: string): Decision => ({ permit: false, reason });

export const resourceFor = (project: string): Resource | undefined =>
  Object.hasOwn(abac, project) ? (abac as Record<string, Resource>)[project] : undefined;

/** Fails closed: an unknown project or attribute value never permits more. */
export function decide(subject: Subject, resource: Resource | undefined, action: Action): Decision {
  if (!atLeast(subject.level, 'read')) return deny('no read access on Forgejo');
  if (!resource) return deny('the project has no ABAC attributes');
  const { agent_access, secrets, criticality, mutation } = resource;
  if (agent_access !== 'read' && agent_access !== 'read-write')
    return deny('agents may not access this project');
  if (secrets !== 'none') return deny('the project holds secrets');
  const elevated = subject.level === 'admin' && !subject.restricted;
  if (criticality !== 'low' && criticality !== 'medium' && !elevated)
    return deny('high-criticality projects need elevated clearance');

  if (!action.writes) return { permit: true, mode: 'full' };
  const mayWrite =
    elevated && agent_access === 'read-write' && (mutation === 'pr-only' || mutation === 'direct');
  if (mayWrite) return { permit: true, mode: 'full' };
  return action.readOnlySetup
    ? { permit: true, mode: 'read-only' }
    : deny('it can write, and has no read-only mode');
}

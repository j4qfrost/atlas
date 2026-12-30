// Cloudflare management API, not Cloudflare Access login for a deployed app.
// Only server-selected resources and fixed read endpoints; never proxy response bodies.
import { PLAYTEST } from '../instance';
import { fail, fetchJson, ok, type IntegrationResult } from './types';

export type CloudTarget = {
  account: string;
  confirmedPlayerHost?: string;
  d1: { id: string; name: string };
  provider?: string;
  services: {
    worker: string;
    host: string;
    application: string;
    audience: string;
    policy?: string;
  }[];
};
export type Finding = { label: string; status: 'match' | 'mismatch' | 'unknown'; detail: string };
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export function targetFor(
  project: string,
  source = process.env.ATLAS_CF_TARGETS
): CloudTarget | null {
  try {
    const t: CloudTarget = JSON.parse(source ?? '{}')[project];
    if (
      !t ||
      !/^[a-f0-9]{32}$/i.test(t.account) ||
      !uuid.test(t.d1.id) ||
      !t.d1.name ||
      !Array.isArray(t.services) ||
      !t.services.length ||
      t.services.length > 8
    )
      return null;
    if (
      t.provider !== undefined &&
      (!uuid.test(t.provider) ||
        new Set(t.services.map((s) => s.policy)).size !== t.services.length)
    )
      return null;
    for (const item of t.services) {
      if (
        (t.provider !== undefined ? !uuid.test(item.policy ?? '') : item.policy !== undefined) ||
        !uuid.test(item.application) ||
        !/^[a-f0-9]{64}$/i.test(item.audience) ||
        !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(item.host) ||
        !/^[a-z0-9-]+$/.test(item.worker)
      )
        return null;
    }
    for (const key of ['host', 'application', 'audience', 'worker'] as const) {
      if (new Set(t.services.map((s) => s[key])).size !== t.services.length) return null;
    }
    return t;
  } catch {
    return null;
  }
}

/** Explicit operator opt-in, pinned to the reviewed hostname. Never use the Arbiter as a fallback. */
export function playtestUrl(): string | null {
  const target = targetFor(PLAYTEST);
  if (!target || target.services.length !== 2) return null;
  const player = target.services.find((s) => s.worker === `${PLAYTEST}-player`);
  const arbiter = target.services.find((s) => s.worker === `${PLAYTEST}-arbiter`);
  if (
    !player ||
    !arbiter ||
    typeof player.host !== 'string' ||
    target.confirmedPlayerHost !== player.host ||
    player.host.endsWith('.workers.dev')
  )
    return null;
  return `https://${player.host}/`;
}

async function read<T>(
  target: CloudTarget,
  token: string,
  path: string
): Promise<IntegrationResult<T>> {
  const r = await fetchJson<{ success: boolean; result: T }>(
    `https://api.cloudflare.com/client/v4/accounts/${target.account}/${path}`,
    { method: 'GET', redirect: 'error', headers: { authorization: `Bearer ${token}` } }
  );
  if (!r.ok) return r;
  return r.data?.success === true && r.data.result != null
    ? ok(r.data.result)
    : fail('invalid response');
}

export async function inspectCloudflare(target: CloudTarget, token: string): Promise<Finding[]> {
  async function check<T>(
    label: string,
    path: string,
    matches: (item: T) => boolean
  ): Promise<Finding> {
    const r = await read<T>(target, token, path);
    if (!r.ok) return { label, status: 'unknown', detail: r.reason };
    if (!matches(r.data))
      return { label, status: 'mismatch', detail: 'Expected configuration not found' };
    return { label, status: 'match', detail: 'Matches configuration' };
  }
  return Promise.all([
    check<{ uuid: string; name: string }>(
      'D1 database',
      `d1/database/${target.d1.id}`,
      (db) => db.uuid === target.d1.id && db.name === target.d1.name
    ),
    ...target.services.flatMap((s) => [
      check<{
        domain: string;
        aud: string;
        type: string;
        allowed_idps?: string[];
        policies?: { id: string }[];
        destinations?: { type: string; uri: string; overrides?: unknown[] }[];
        allow_authenticate_via_warp?: boolean;
        options_preflight_bypass?: boolean;
      }>(
        `${s.worker} · Access`,
        `access/apps/${s.application}`,
        (app) =>
          app.type === 'self_hosted' &&
          app.domain === s.host &&
          app.aud === s.audience &&
          (!target.provider ||
            (app.allowed_idps?.length === 1 &&
              app.allowed_idps[0] === target.provider &&
              app.policies?.length === 1 &&
              app.policies[0]?.id === s.policy &&
              app.destinations?.length === 1 &&
              app.destinations[0]?.type === 'public' &&
              app.destinations[0].uri === s.host &&
              !app.destinations[0].overrides?.length &&
              !app.allow_authenticate_via_warp &&
              !app.options_preflight_bypass))
      ),
      check<{ hostname: string; service: string; enabled: boolean }[]>(
        `${s.worker} · domain`,
        `workers/domains?hostname=${encodeURIComponent(s.host)}`,
        (domains) =>
          Array.isArray(domains) &&
          domains.some(
            (d) => d?.hostname === s.host && d.service === s.worker && d.enabled === true
          )
      )
    ])
  ]);
}

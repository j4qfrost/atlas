import { createHash, randomBytes } from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';
import { safeFetch } from './integrations/types';

// An Atlas login authorizes the workspace; this separate grant is only for
// reading Cloudflare. A process restart invalidates outstanding grants.
const base = 'https://dash.cloudflare.com/oauth2';
const options = { path: '/workspace', httpOnly: true, secure: true, sameSite: 'lax' as const };
const stateName = 'atlas_cf_state';
const grantName = 'atlas_cf_grant';
const random = () => randomBytes(32).toString('base64url');
type Pending = { owner: string; project: string; verifier: string; expires: number };
type Grant = { owner: string; token: string; expires: number };
const pending = new Map<string, Pending>();
const grants = new Map<string, Grant>();

function remember<T extends { expires: number }>(map: Map<string, T>, key: string, entry: T) {
  if (map.size >= 64) map.delete(map.keys().next().value as string);
  map.set(key, entry);
  setTimeout(() => map.delete(key), entry.expires - Date.now()).unref();
}

function config() {
  const {
    ATLAS_CF_CLIENT_ID: id,
    ATLAS_CF_CLIENT_SECRET: secret,
    ATLAS_CF_SCOPES: scopes,
    ATLAS_ORIGIN: origin
  } = process.env;
  if (!id || !secret || !scopes || !origin || !/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(origin))
    return null;
  // Request no write permissions or offline/refresh grants.
  if (!scopes.split(' ').every((s) => /^[a-z0-9_.-]+\.read$/.test(s))) return null;
  return { id, secret, scopes, callback: `${origin}/workspace/cloudflare/callback` };
}

export const oauthAvailable = () => Boolean(config());

export function beginGrant(owner: string, project: string, cookies: Cookies) {
  const cfg = config();
  if (!cfg) return null;
  const state = random();
  const verifier = random();
  remember(pending, state, { owner, project, verifier, expires: Date.now() + 300_000 });
  cookies.set(stateName, state, { ...options, maxAge: 300 });
  const query = new URLSearchParams({
    client_id: cfg.id,
    redirect_uri: cfg.callback,
    response_type: 'code',
    state,
    scope: cfg.scopes,
    code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url')
  });
  return `${base}/auth?${query}`;
}

export async function completeGrant(owner: string, query: URLSearchParams, cookies: Cookies) {
  const cfg = config();
  const state = query.get('state');
  if (!cfg || !state || state !== cookies.get(stateName)) return null;
  const flow = pending.get(state);
  pending.delete(state);
  cookies.delete(stateName, options);
  const code = query.get('code');
  if (!flow || flow.owner !== owner || flow.expires <= Date.now() || !code) return null;
  const auth = Buffer.from(`${cfg.id}:${cfg.secret}`).toString('base64');
  const r = await safeFetch(`${base}/token`, {
    method: 'POST',
    redirect: 'error',
    headers: { authorization: `Basic ${auth}` },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: cfg.callback,
      code_verifier: flow.verifier
    })
  });
  if (!r?.ok) return null;
  const value = await r.json().catch(() => null);
  if (
    typeof value?.access_token !== 'string' ||
    !value.access_token ||
    !Number.isSafeInteger(value.expires_in) ||
    value.expires_in < 1
  )
    return null;
  const maxAge = Math.min(3600, value.expires_in);
  const key = random();
  forgetGrant(cookies);
  remember(grants, key, { owner, token: value.access_token, expires: Date.now() + maxAge * 1000 });
  cookies.set(grantName, key, { ...options, maxAge });
  return flow.project;
}

export function forgetGrant(cookies: Cookies) {
  grants.delete(cookies.get(grantName) ?? '');
  cookies.delete(grantName, options);
}

export function cloudCredential(owner: string | undefined, cookies: Cookies) {
  if (!owner) return null;
  const grant = grants.get(cookies.get(grantName) ?? '');
  if (grant?.owner === owner && grant.expires > Date.now())
    return { kind: 'OAuth', token: grant.token };
  const token = process.env.ATLAS_CF_READ_TOKEN;
  return token ? { kind: 'Server token', token } : null;
}

// The viewer is per REQUEST, not per process: in OAuth mode the hook resolves it (session +
// Forgejo grants, see access.ts) and everything downstream reads it from here. Outside a request
// (scripts, tests, module init) it falls back to the ATLAS_VIEW env, as before.

import { AsyncLocalStorage } from 'node:async_hooks';
import type { Visibility } from '../types.js';
import type { Access } from './access';

export interface RequestContext {
  /** 'internal' = sees everything (site admin / owner); 'public' = the portfolio plus `access` */
  view: Visibility;
  /** the viewer's resolved grants; absent outside OAuth mode */
  access?: Access;
  /** the studio checkout this viewer edits (per-user worktree in push mode) */
  studioRoot?: string;
  /** that worktree's branch (studio-<login>) */
  studioBranch?: string;
  /** stable per-user key ("forgejo:<id>") for worktrees, locks and caches */
  userKey?: string;
  /** per-request memo (e.g. the filtered project list) */
  memo?: Map<string, unknown>;
}

export const requestContext = new AsyncLocalStorage<RequestContext>();

export const requestView = (): Visibility | undefined => requestContext.getStore()?.view;
export const requestAccess = (): Access | undefined => requestContext.getStore()?.access;

/** Memoize `fn` for the rest of this request (no-op caching outside a request). */
export function perRequest<T>(key: string, fn: () => T): T {
  const ctx = requestContext.getStore();
  if (!ctx) return fn();
  ctx.memo ??= new Map();
  if (ctx.memo.has(key)) return ctx.memo.get(key) as T;
  const v = fn();
  ctx.memo.set(key, v);
  return v;
}

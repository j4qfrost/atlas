// The view (public | internal) is now per REQUEST, not per process: in OAuth mode the hook sets it
// from the session, and everything downstream keeps calling currentView() unchanged. Outside a
// request (scripts, tests, module init) it falls back to the ATLAS_VIEW env, as before.

import { AsyncLocalStorage } from 'node:async_hooks';
import type { Visibility } from '../types.js';

export interface RequestContext {
  view: Visibility;
}

export const requestContext = new AsyncLocalStorage<RequestContext>();

export const requestView = (): Visibility | undefined => requestContext.getStore()?.view;
